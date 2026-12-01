import { readFileSync } from "node:fs";
import {
  createDrainImport,
  createOrganization,
  getDrainImport,
  getDrainImportErrorLog,
  parseOverpassResponse,
  retryDrainImport,
  type MailJob,
} from "@padvinder/db";
import { createTestDatabase, type TestDatabase } from "@padvinder/db/testing";
import { collectLines } from "@padvinder/logging";
import { createTestLogger } from "@padvinder/logging/testing";
import { sql } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, expect, test, vi } from "vitest";
import {
  DRAIN_IMPORT_DEAD_QUEUE,
  DRAIN_IMPORT_QUEUE,
  DRAIN_IMPORT_QUEUE_OPTIONS,
  ensureDrainImportQueue,
} from "@padvinder/queues";
import { PgBoss } from "pg-boss";
import {
  handleDeadDrainImport,
  handleDrainImportJob,
  registerDrainImportJobs,
  runDrainImport,
} from "./drain-import";
import { expireDrainImports } from "@padvinder/db";
import {
  createOverpassClient,
  OverpassUnavailableError,
  type OverpassClient,
} from "./overpass-client";

const fixture = parseOverpassResponse(
  JSON.parse(
    readFileSync(
      new URL(
        "../../../../packages/db/src/street-network/fixtures/overpass-houten.json",
        import.meta.url,
      ),
      "utf8",
    ),
  ),
);

let t: TestDatabase | undefined;
let counter = 0;
let jobs: MailJob[] = [];
const queueMail = async (_tx: unknown, job: MailJob) => {
  jobs.push(job);
};
const logger = createTestLogger();
beforeAll(async () => {
  t = await createTestDatabase();
});
afterAll(async () => {
  await t?.drop();
});
beforeEach(() => {
  jobs = [];
});

async function upload() {
  counter += 1;
  const org = await createOrganization(
    t!.db,
    { name: `Streets ${counter}`, adminEmail: `streets-${counter}@example.test` },
    { kind: "system" },
  );
  const file = Buffer.from(
    JSON.stringify({
      type: "FeatureCollection",
      features: [
        {
          type: "Feature",
          properties: { id: "1" },
          geometry: { type: "Point", coordinates: [5.175, 52.0325] },
        },
      ],
    }),
  );
  const result = await createDrainImport(
    t!.db,
    { organizationId: org.id, createdBy: org.adminUserId, fileName: "p.geojson", file, srid: 4326 },
    { queueDrainImport: async () => {} },
  );
  if (result.outcome !== "created") throw new Error("upload failed");
  return result.drainImport.id;
}

const fakeOverpass = () => {
  const fetchBox = vi.fn<OverpassClient["fetchBox"]>(async () => ({
    response: fixture,
    source: "overpass.test",
  }));
  return { fetchBox };
};
const deps = (overpass: OverpassClient) => ({
  db: t!.db,
  overpass,
  queueMail,
  logger: logger.logger,
});

const runImport = (overpass: OverpassClient, id: string) =>
  runDrainImport(deps(overpass), id, collectLines(logger.logger, { drainImportId: id }));

test("fetches the missing cells once, builds the overview, and queues the ready mail", async () => {
  const id = await upload();
  const overpass = fakeOverpass();
  expect(await runImport(overpass, id)).toBe("ready");
  expect(overpass.fetchBox).toHaveBeenCalled();
  expect((await getDrainImport(t!.db, id))?.status).toBe("ready");
  expect(jobs).toEqual([{ kind: "drain-import-ready", drainImportId: id }]);
  expect(logger.text()).not.toMatch(/5\.17|52\.03/);
});

test("a second import in the same area fetches nothing", async () => {
  const first = await upload();
  await runImport(fakeOverpass(), first);
  const second = await upload();
  const overpass = fakeOverpass();
  expect(await runImport(overpass, second)).toBe("ready");
  expect(overpass.fetchBox).not.toHaveBeenCalled();
});

test("when Overpass stays unavailable the import fails and the failed mail is queued", async () => {
  const id = await upload();
  // Another area than the earlier tests, so something is missing.
  await t!.db.execute(sql`delete from street_network_cells`);
  const overpass = {
    fetchBox: vi.fn<OverpassClient["fetchBox"]>(async () => {
      throw new OverpassUnavailableError();
    }),
  };
  expect(await runImport(overpass, id)).toBe("failed");
  expect((await getDrainImport(t!.db, id))?.status).toBe("failed");
  expect(jobs).toEqual([{ kind: "drain-import-failed", drainImportId: id }]);
});

test("a job for an import that is no longer preparing does nothing", async () => {
  const id = await upload();
  await runImport(fakeOverpass(), id);
  jobs = [];
  const overpass = fakeOverpass();
  expect(await runImport(overpass, id)).toBe("skipped");
  expect(overpass.fetchBox).not.toHaveBeenCalled();
  expect(jobs).toEqual([]);
});

test("the expiry job expires old overviews", async () => {
  const id = await upload();
  await runImport(fakeOverpass(), id);
  expect(await expireDrainImports(t!.db, new Date(Date.now() + 8 * 86_400_000))).toBeGreaterThan(0);
  expect((await getDrainImport(t!.db, id))?.status).toBe("expired");
});

const job = (drainImportId: string, retryCount: number, retryLimit = 2) => ({
  name: "drain-import",
  id: "job-1",
  data: { drainImportId },
  retryCount,
  retryLimit,
});
const crashing = () => ({
  fetchBox: vi.fn<OverpassClient["fetchBox"]>(async () => {
    throw new Error("boom");
  }),
});

test("the last failed try fails the import and queues the failed mail; an earlier one does not", async () => {
  const id = await upload();
  await t!.db.execute(sql`delete from street_network_cells`);
  await expect(handleDrainImportJob(deps(crashing()), job(id, 1))).rejects.toThrow("boom");
  expect((await getDrainImport(t!.db, id))?.status).toBe("preparing");
  expect(jobs).toEqual([]);
  await expect(handleDrainImportJob(deps(crashing()), job(id, 2))).rejects.toThrow("boom");
  expect((await getDrainImport(t!.db, id))?.status).toBe("failed");
  expect(jobs).toEqual([{ kind: "drain-import-failed", drainImportId: id }]);
});

test("a dead-lettered job fails its import and queues exactly one failed mail", async () => {
  const id = await upload();
  const dead = { name: "drain-import-dead", id: "job-2", data: { drainImportId: id } };
  await handleDeadDrainImport(deps(fakeOverpass()), dead);
  await handleDeadDrainImport(deps(fakeOverpass()), dead);
  expect((await getDrainImport(t!.db, id))?.status).toBe("failed");
  expect(jobs).toEqual([{ kind: "drain-import-failed", drainImportId: id }]);
  expect(
    logger
      .entries()
      .some(
        (e) =>
          e.msg === "A drain import job died; the drain import failed" && e.drainImportId === id,
      ),
  ).toBe(true);
});

test("a dead-lettered job for an import that is no longer preparing does nothing", async () => {
  const id = await upload();
  await runImport(fakeOverpass(), id);
  jobs = [];
  await handleDeadDrainImport(deps(fakeOverpass()), {
    name: "drain-import-dead",
    id: "job-3",
    data: { drainImportId: id },
  });
  expect((await getDrainImport(t!.db, id))?.status).toBe("ready");
  expect(jobs).toEqual([]);
});

test("the queue names the dead queue, and a failed job there fails its import without the main handler", async () => {
  const id = await upload();
  const boss = new PgBoss(t!.url);
  boss.on("error", (error) => console.error(error));
  await boss.start();
  try {
    const options = { ...DRAIN_IMPORT_QUEUE_OPTIONS, retryLimit: 0 };
    await ensureDrainImportQueue(boss, options);
    expect((await boss.getQueue(DRAIN_IMPORT_QUEUE))?.deadLetter).toBe(DRAIN_IMPORT_DEAD_QUEUE);
    // Fail the job by hand, before any main worker exists: only pg-boss's dead-lettering can
    // then reach the import.
    const jobId = await boss.send(DRAIN_IMPORT_QUEUE, { drainImportId: id });
    const [fetched] = await boss.fetch(DRAIN_IMPORT_QUEUE);
    expect(fetched?.id).toBe(jobId);
    await boss.fail(DRAIN_IMPORT_QUEUE, jobId!);
    await registerDrainImportJobs(boss, { ...deps(crashing()), queueOptions: options });
    await expect
      .poll(async () => (await getDrainImport(t!.db, id))?.status, { timeout: 15_000 })
      .toBe("failed");
    expect(jobs).toEqual([{ kind: "drain-import-failed", drainImportId: id }]);
    expect(
      logger.entries().some((e) => e.msg === "A drain import job died; the drain import failed"),
    ).toBe(true);
  } finally {
    await boss.stop({ graceful: true, timeout: 5_000 });
  }
}, 30_000);

const parseLog = (log: string | null | undefined) =>
  (log ?? "")
    .trim()
    .split("\n")
    .map((line) => JSON.parse(line) as Record<string, unknown>);

test("when Overpass stays unavailable the error log holds one line per attempt, and no coordinate", async () => {
  const id = await upload();
  await t!.db.execute(sql`delete from street_network_cells`);
  const overpass = createOverpassClient({
    endpoints: ["https://one.overpass.test/api", "https://two.overpass.test/api"],
    fetch: (async () => new Response("busy", { status: 503 })) as unknown as typeof fetch,
    sleep: async () => {},
    attemptsPerEndpoint: 2,
  });
  expect(await runImport(overpass, id)).toBe("failed");

  const log = await getDrainImportErrorLog(t!.db, id);
  const attempts = parseLog(log).filter((line) => line.msg === "Overpass did not give streets");
  expect(attempts.map((line) => [line.host, line.attempt, line.status])).toEqual([
    ["one.overpass.test", 1, 503],
    ["one.overpass.test", 2, 503],
    ["two.overpass.test", 1, 503],
    ["two.overpass.test", 2, 503],
  ]);
  const lines = parseLog(log);
  expect(lines[0]).toMatchObject({ msg: "Fetching streets", drainImportId: id, service: "test" });
  expect(lines.at(-1)).toMatchObject({
    msg: "Overpass stayed unavailable; the drain import failed",
    drainImportId: id,
  });
  // The drain lies at 5.175, 52.0325: no number like that, nor any box, is in the log.
  expect(log).not.toMatch(/\b5\.1\d*|\b52\.0\d*/);
});

test("a successful import has no error log; a retry clears the log of a failed one", async () => {
  const ok = await upload();
  expect(await runImport(fakeOverpass(), ok)).toBe("ready");
  expect(await getDrainImportErrorLog(t!.db, ok)).toBeNull();

  const failed = await upload();
  await t!.db.execute(sql`delete from street_network_cells`);
  const unavailable = {
    fetchBox: vi.fn<OverpassClient["fetchBox"]>(async () => {
      throw new OverpassUnavailableError();
    }),
  };
  expect(await runImport(unavailable, failed)).toBe("failed");
  expect(await getDrainImportErrorLog(t!.db, failed)).toContain(failed);
  const retried = await retryDrainImport(t!.db, failed, { queueDrainImport: async () => {} });
  expect(retried.outcome).toBe("queued");
  expect(await getDrainImportErrorLog(t!.db, failed)).toBeNull();
  expect(
    await getDrainImportErrorLog(t!.db, "01a23312-7cb2-7ba6-a777-65b1459a79a2"),
  ).toBeUndefined();
});

test("the last failed try stores its lines, ending with the error", async () => {
  const id = await upload();
  await t!.db.execute(sql`delete from street_network_cells`);
  await expect(handleDrainImportJob(deps(crashing()), job(id, 2))).rejects.toThrow("boom");
  const lines = parseLog(await getDrainImportErrorLog(t!.db, id));
  expect(lines.at(-1)).toMatchObject({
    msg: "Drain import dropped after the last try",
    drainImportId: id,
    job: { name: "drain-import", id: "job-1" },
    err: { message: "boom" },
  });
});

test("a dead-lettered job stores the line that it died, with its job ID", async () => {
  const id = await upload();
  await handleDeadDrainImport(deps(fakeOverpass()), {
    name: "drain-import-dead",
    id: "job-9",
    data: { drainImportId: id },
  });
  const lines = parseLog(await getDrainImportErrorLog(t!.db, id));
  expect(lines).toHaveLength(1);
  expect(lines[0]).toMatchObject({
    msg: "A drain import job died; the drain import failed",
    drainImportId: id,
    job: { id: "job-9" },
  });
});

test("a dead-lettered job whose import is no longer preparing writes no error line", async () => {
  const id = await upload();
  await runImport(fakeOverpass(), id);
  const before = logger.entries().length;
  await handleDeadDrainImport(deps(fakeOverpass()), {
    name: "drain-import-dead",
    id: "job-10",
    data: { drainImportId: id },
  });
  const added = logger.entries().slice(before);
  expect(added.map((e) => [e.level, e.msg])).toEqual([
    ["info", "A dead drain import job found its import closed"],
  ]);
  expect(await getDrainImportErrorLog(t!.db, id)).toBeNull();
});
