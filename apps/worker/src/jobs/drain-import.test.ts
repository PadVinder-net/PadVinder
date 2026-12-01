import { readFileSync } from "node:fs";
import {
  createDrainImport,
  createOrganization,
  getDrainImport,
  parseOverpassResponse,
  type MailJob,
} from "@padvinder/db";
import { createTestDatabase, type TestDatabase } from "@padvinder/db/testing";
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
import { OverpassUnavailableError, type OverpassClient } from "./overpass-client";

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

test("fetches the missing cells once, builds the overview, and queues the ready mail", async () => {
  const id = await upload();
  const overpass = fakeOverpass();
  expect(await runDrainImport(deps(overpass), id)).toBe("ready");
  expect(overpass.fetchBox).toHaveBeenCalled();
  expect((await getDrainImport(t!.db, id))?.status).toBe("ready");
  expect(jobs).toEqual([{ kind: "drain-import-ready", drainImportId: id }]);
  expect(logger.text()).not.toMatch(/5\.17|52\.03/);
});

test("a second import in the same area fetches nothing", async () => {
  const first = await upload();
  await runDrainImport(deps(fakeOverpass()), first);
  const second = await upload();
  const overpass = fakeOverpass();
  expect(await runDrainImport(deps(overpass), second)).toBe("ready");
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
  expect(await runDrainImport(deps(overpass), id)).toBe("failed");
  expect((await getDrainImport(t!.db, id))?.status).toBe("failed");
  expect(jobs).toEqual([{ kind: "drain-import-failed", drainImportId: id }]);
});

test("a job for an import that is no longer preparing does nothing", async () => {
  const id = await upload();
  await runDrainImport(deps(fakeOverpass()), id);
  jobs = [];
  const overpass = fakeOverpass();
  expect(await runDrainImport(deps(overpass), id)).toBe("skipped");
  expect(overpass.fetchBox).not.toHaveBeenCalled();
  expect(jobs).toEqual([]);
});

test("the expiry job expires old overviews", async () => {
  const id = await upload();
  await runDrainImport(deps(fakeOverpass()), id);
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
  await runDrainImport(deps(fakeOverpass()), id);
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
