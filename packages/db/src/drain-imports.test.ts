import { gunzipSync, gzipSync } from "node:zlib";
import { count, eq } from "drizzle-orm";
import pg from "pg";
import { afterAll, beforeAll, expect, test } from "vitest";
import { createTestDatabase, type TestDatabase } from "./testing";
import { metersBetween } from "./sql/testing";
import { createOrganization, createWorkingGroup } from "./admin";
import type { DrainImportJob } from "./drain-import-jobs";
import { buildDrainImportOverview, failDrainImport } from "./drain-import-overview";
import {
  applyDrainImport,
  createDrainImport,
  discardDrainImport,
  expireDrainImports,
  getDrainImportErrorLog,
  getDrainImport,
  retryDrainImport,
  transformToWgs84,
} from "./drain-imports";
import { liveEventsChannel, notify } from "./notifications";
import { listDrainImportRows } from "./drain-import-rows";
import { drainsStamp, organizationExists } from "./drains-lock";
import { auditLogEntries, drainImportRows, drainImports, drainRevisions, drains } from "./schema";
import { importTestDrains } from "./drains-testing";
import { createTransect } from "./transects";
import { buildTestLine } from "./transects-testing";

let t: TestDatabase | undefined;
let base: { organizationId: string; createdBy: string; fileName: string };
const jobs: DrainImportJob[] = [];
const queueDrainImport = async (_tx: unknown, job: DrainImportJob) => {
  jobs.push(job);
};

beforeAll(async () => {
  t = await createTestDatabase();
  const org = await createOrganization(
    t.db,
    { name: "Drains test", adminEmail: "drains-admin@example.test" },
    { kind: "system" },
  );
  base = { organizationId: org.id, createdBy: org.adminUserId, fileName: "putten.geojson" };
});
afterAll(async () => {
  await t?.drop();
});

const rd = (features: [string, number, number][]) =>
  Buffer.from(
    JSON.stringify({
      type: "FeatureCollection",
      crs: { type: "name", properties: { name: "urn:ogc:def:crs:EPSG::28992" } },
      features: features.map(([id, x, y]) => ({
        type: "Feature",
        properties: { id, type: "kolk 300x500" },
        geometry: { type: "Point", coordinates: [x, y] },
      })),
    }),
  );
const wgs = (features: [string, number, number][]) =>
  Buffer.from(
    JSON.stringify({
      type: "FeatureCollection",
      features: features.map(([id, x, y]) => ({
        type: "Feature",
        properties: { id },
        geometry: { type: "Point", coordinates: [x, y] },
      })),
    }),
  );

async function meters(
  a: { longitude: number; latitude: number },
  b: { longitude: number; latitude: number },
) {
  return metersBetween(t!.db, a, b);
}
const countImports = async () => (await t!.db.select({ n: count() }).from(drainImports))[0]!.n;

test("RD New converts to where Amersfoort's reference point lies", async () => {
  const [p] = await transformToWgs84(t!.db, [{ x: 155000, y: 463000 }], 28992);
  expect(await meters(p!, { longitude: 5.38720621, latitude: 52.1551744 })).toBeLessThan(2);
});

test("transformToWgs84 keeps the input order", async () => {
  const out = await transformToWgs84(
    t!.db,
    [
      { x: 155000, y: 463000 },
      { x: 136912.34, y: 453711.08 },
    ],
    28992,
  );
  expect(out).toHaveLength(2);
  expect(out[0]!.latitude).toBeGreaterThan(out[1]!.latitude);
});

test("a file in RD New and the same drains in WGS84 give the same location, and keep the original coordinates exactly", async () => {
  const [p] = await transformToWgs84(t!.db, [{ x: 136912.34, y: 453711.08 }], 28992);
  const a = await createDrainImport(
    t!.db,
    { ...base, file: rd([["1", 136912.34, 453711.08]]) },
    { queueDrainImport },
  );
  const b = await createDrainImport(
    t!.db,
    { ...base, file: wgs([["1", p!.longitude, p!.latitude]]), srid: 4326 },
    { queueDrainImport },
  );
  if (a.outcome !== "created" || b.outcome !== "created") throw new Error("not created");
  const rowOf = async (id: string) =>
    (await t!.db.select().from(drainImportRows).where(eq(drainImportRows.drainImportId, id)))[0]!;
  const ra = await rowOf(a.drainImport.id);
  const rb = await rowOf(b.drainImport.id);
  expect(
    await meters(
      { longitude: ra.location.x, latitude: ra.location.y },
      { longitude: rb.location.x, latitude: rb.location.y },
    ),
  ).toBeLessThan(0.001);
  expect(ra.originalX).toBe(136912.34);
  expect(ra.originalY).toBe(453711.08);
  expect(a.drainImport).toMatchObject({ srid: 28992, sridSource: "file", status: "preparing" });
  expect(b.drainImport).toMatchObject({ srid: 4326, sridSource: "form" });
});

test("refuses a file with a point outside the Netherlands and stores nothing", async () => {
  const before = await countImports();
  jobs.length = 0;
  const result = await createDrainImport(
    t!.db,
    {
      ...base,
      file: rd([
        ["1", 136912.34, 453711.08],
        ["2", 20, 30],
      ]),
    },
    { queueDrainImport },
  );
  expect(result).toEqual({
    outcome: "invalid_file",
    issues: [
      { path: "features.1.geometry", code: "outside_netherlands", message: expect.any(String) },
    ],
  });
  expect(await countImports()).toBe(before);
  expect(jobs).toEqual([]);
});

test("a WGS84 file uploaded as RD New is refused, not guessed", async () => {
  const result = await createDrainImport(
    t!.db,
    {
      ...base,
      file: wgs([
        ["1", 5.1, 52.1],
        ["2", 5.2, 52.2],
      ]),
      srid: 28992,
    },
    { queueDrainImport },
  );
  expect(result).toMatchObject({ outcome: "invalid_file" });
  if (result.outcome !== "invalid_file") return;
  expect(result.issues.map((i) => [i.path, i.code])).toEqual([
    ["features.0.geometry", "outside_netherlands"],
    ["features.1.geometry", "outside_netherlands"],
  ]);
});

test("without a coordinate system in the file or the form the answer says so", async () => {
  const result = await createDrainImport(
    t!.db,
    { ...base, file: wgs([["1", 5.1, 52.1]]) },
    { queueDrainImport },
  );
  expect(result).toEqual({ outcome: "coordinate_system_required" });
});

test("a crs in the file and another in the form is a conflict", async () => {
  const result = await createDrainImport(
    t!.db,
    { ...base, file: rd([["1", 136912.34, 453711.08]]), srid: 4326 },
    { queueDrainImport },
  );
  expect(result).toEqual({
    outcome: "invalid_file",
    issues: [{ path: "crs", code: "crs_conflict", message: expect.any(String) }],
  });
});

test("the same srid in the file and the form is no conflict", async () => {
  const result = await createDrainImport(
    t!.db,
    { ...base, file: rd([["9", 136912.34, 453711.08]]), srid: 28992 },
    { queueDrainImport },
  );
  expect(result.outcome).toBe("created");
});

test("a file over the size limit is refused", async () => {
  const result = await createDrainImport(
    t!.db,
    { ...base, file: Buffer.alloc(10 * 1024 * 1024 + 1) },
    { queueDrainImport },
  );
  expect(result).toMatchObject({ outcome: "invalid_file", issues: [{ code: "too_large" }] });
});

test("stores the file gzipped, its rows, and queues one job", async () => {
  jobs.length = 0;
  const file = rd([
    ["a1", 136912.34, 453711.08],
    ["a2", 136950, 453720],
  ]);
  const result = await createDrainImport(t!.db, { ...base, file }, { queueDrainImport });
  if (result.outcome !== "created") throw new Error("not created");
  const id = result.drainImport.id;
  const [row] = await t!.db.select().from(drainImports).where(eq(drainImports.id, id));
  expect(gunzipSync(row!.fileGzip!).equals(file)).toBe(true);
  expect(row).toMatchObject({ fileSizeBytes: file.length, rowCount: 2 });
  const rows = await t!.db
    .select()
    .from(drainImportRows)
    .where(eq(drainImportRows.drainImportId, id));
  expect(rows.map((r) => [r.featureIndex, r.municipalId, r.type]).sort()).toEqual([
    [0, "a1", "kolk 300x500"],
    [1, "a2", "kolk 300x500"],
  ]);
  expect(jobs).toEqual([{ drainImportId: id }]);
  expect(await getDrainImport(t!.db, id)).toEqual(result.drainImport);
  expect(result.drainImport).not.toHaveProperty("fileGzip");
});

test("stores a large file in batches", async () => {
  const features: [string, number, number][] = Array.from({ length: 5000 }, (_, i) => [
    `b${i}`,
    136000 + i,
    453000,
  ]);
  const result = await createDrainImport(
    t!.db,
    { ...base, file: rd(features) },
    { queueDrainImport },
  );
  if (result.outcome !== "created") throw new Error("not created");
  const [counted] = await t!.db
    .select({ n: count() })
    .from(drainImportRows)
    .where(eq(drainImportRows.drainImportId, result.drainImport.id));
  expect(counted?.n).toBe(5000);
});

test("the file name is the base name, on one line, at most 200 characters", async () => {
  const result = await createDrainImport(
    t!.db,
    {
      ...base,
      fileName: `C:\\x\\${"n".repeat(300)}.geojson`,
      file: rd([["f1", 136912.34, 453711.08]]),
    },
    { queueDrainImport },
  );
  if (result.outcome !== "created") throw new Error("not created");
  expect(result.drainImport.fileName).toBe("n".repeat(200));
  const multi = await createDrainImport(
    t!.db,
    { ...base, fileName: "a/b\nc.geojson", file: rd([["f1", 136912.34, 453711.08]]) },
    { queueDrainImport },
  );
  if (multi.outcome !== "created") throw new Error("not created");
  expect(multi.drainImport.fileName).toBe("b c.geojson");
});

test("drainsStamp is 0:|0: for none and organizationExists tells", async () => {
  expect(await drainsStamp(t!.db, base.organizationId)).toBe("0:|0:");
  expect(await organizationExists(t!.db, base.organizationId)).toBe(true);
  expect(await organizationExists(t!.db, "0198f9c0-0000-7000-8000-000000000000")).toBe(false);
});

// Applying, discarding, retrying and expiring.

let orgCounter = 0;
async function newOrg() {
  orgCounter += 1;
  const org = await createOrganization(
    t!.db,
    { name: `Apply ${orgCounter}`, adminEmail: `apply-${orgCounter}@example.test` },
    { kind: "system" },
  );
  return { organizationId: org.id, createdBy: org.adminUserId };
}
const noMail = async () => {};
const LON = 5.1;
const spot = (id: string, meters: number, type = "kolk") =>
  [id, LON + meters / 70000, 52.1, type] as const;

function file(spots: (readonly [string, number, number, string])[]) {
  return Buffer.from(
    JSON.stringify({
      type: "FeatureCollection",
      features: spots.map(([id, x, y, type]) => ({
        type: "Feature",
        properties: { id, type },
        geometry: { type: "Point", coordinates: [x, y] },
      })),
    }),
  );
}

async function readyImport(
  org: Awaited<ReturnType<typeof newOrg>>,
  spots: (readonly [string, number, number, string])[],
) {
  const created = await createDrainImport(
    t!.db,
    { ...org, fileName: "p.geojson", file: file(spots), srid: 4326 },
    { queueDrainImport },
  );
  if (created.outcome !== "created") throw new Error("not created");
  const id = created.drainImport.id;
  await buildDrainImportOverview(t!.db, id, { queueMail: noMail });
  return id;
}

const apply = (id: string, actor: Parameters<typeof applyDrainImport>[2] = { kind: "system" }) =>
  applyDrainImport(t!.db, { drainImportId: id }, actor, { queueDrainImport });
const drainsOf = (organizationId: string) =>
  t!.db.select().from(drains).where(eq(drains.organizationId, organizationId));
const auditOf = (id: string) =>
  t!.db.select().from(auditLogEntries).where(eq(auditLogEntries.subjectId, id));

async function listen() {
  const listener = new pg.Client({ connectionString: t!.url });
  await listener.connect();
  const received: { type: string; organizationId?: string }[] = [];
  listener.on("notification", (m) => received.push(JSON.parse(m.payload ?? "")));
  await listener.query(`LISTEN ${liveEventsChannel.name}`);
  let marker = 0;
  return {
    async drain() {
      const beatAt = new Date(Date.UTC(2027, 3, 1, 12, 0, marker++)).toISOString();
      await t!.db.transaction((tx) =>
        notify(tx, liveEventsChannel, { type: "worker-heartbeat", beatAt }),
      );
      for (let i = 0; i < 100; i++) {
        const at = received.findIndex((e) => e.type === "worker-heartbeat");
        if (at >= 0) {
          return received.splice(0, at + 1).slice(0, at);
        }
        await new Promise((r) => setTimeout(r, 50));
      }
      throw new Error("marker did not arrive");
    },
    close: () => listener.end(),
  };
}

test("applying inserts the new drains, writes one audit entry and one event", async () => {
  const org = await newOrg();
  const id = await readyImport(org, [spot("1", 0), spot("2", 10)]);
  const events = await listen();
  const result = await apply(id, { kind: "user", userId: org.createdBy });
  expect(result).toMatchObject({
    outcome: "applied",
    drainImport: { status: "applied", appliedBy: org.createdBy },
  });
  expect(await drainsOf(org.organizationId)).toHaveLength(2);
  expect(await auditOf(id)).toEqual([
    expect.objectContaining({
      action: "drain_import.applied",
      subjectType: "drain_import",
      details: { newCount: 2, changedCount: 0, unchangedCount: 0, missingCount: 0 },
    }),
  ]);
  expect(await events.drain()).toEqual([
    { type: "drains-changed", organizationId: org.organizationId },
  ]);
  await events.close();
});

test("the same file twice: the second import is all unchanged and applying it changes nothing", async () => {
  const org = await newOrg();
  await apply(await readyImport(org, [spot("1", 0), spot("2", 10)]));
  const before = await drainsOf(org.organizationId);
  const second = await readyImport(org, [spot("1", 0), spot("2", 10)]);
  const events = await listen();
  expect(await apply(second)).toMatchObject({
    outcome: "applied",
    drainImport: { newCount: 0, changedCount: 0, unchangedCount: 2 },
  });
  expect(await auditOf(second)).toEqual([]);
  expect(await events.drain()).toEqual([]);
  await events.close();
  expect(await t!.db.select().from(drainRevisions)).not.toContainEqual(
    expect.objectContaining({ drainImportId: second }),
  );
  expect((await drainsOf(org.organizationId)).map((d) => d.updatedAt.getTime()).sort()).toEqual(
    before.map((d) => d.updatedAt.getTime()).sort(),
  );
});

test("a changed type and a moved drain each get a revision with before and after", async () => {
  const org = await newOrg();
  await apply(await readyImport(org, [spot("1", 0), spot("2", 10)]));
  const stored = await drainsOf(org.organizationId);
  const moved = await readyImport(org, [spot("1", 0, "nieuw type"), spot("2", 14)]);
  expect(await apply(moved)).toMatchObject({
    outcome: "applied",
    drainImport: { changedCount: 2 },
  });
  const revisions = await t!.db
    .select()
    .from(drainRevisions)
    .where(eq(drainRevisions.drainImportId, moved));
  expect(revisions).toHaveLength(2);
  const idOf = (m: string) => stored.find((d) => d.municipalId === m)!.id;
  const typeRev = revisions.find((r) => r.drainId === idOf("1"))!;
  expect(typeRev.before).toEqual({ type: "kolk" });
  expect(typeRev.after).toEqual({ type: "nieuw type" });
  const moveRev = revisions.find((r) => r.drainId === idOf("2"))!;
  expect(Object.keys(moveRev.before as object).sort()).toEqual(
    [
      "distanceToStreetM",
      "houseNumber",
      "location",
      "originalSrid",
      "originalX",
      "originalY",
      "street",
    ].sort(),
  );
  expect((moveRev.after as { location: { longitude: number } }).location.longitude).toBeCloseTo(
    LON + 14 / 70000,
    6,
  );
  const now = await drainsOf(org.organizationId);
  expect(now.find((d) => d.municipalId === "1")!.type).toBe("nieuw type");
  expect(now.find((d) => d.municipalId === "2")!.location.x).toBeCloseTo(LON + 14 / 70000, 6);
});

test("a drain missing from the file stays", async () => {
  const org = await newOrg();
  await apply(await readyImport(org, [spot("1", 0), spot("2", 10)]));
  const next = await readyImport(org, [spot("1", 0)]);
  expect(await apply(next)).toMatchObject({ outcome: "applied", drainImport: { missingCount: 1 } });
  expect(await drainsOf(org.organizationId)).toHaveLength(2);
});

test("applying an applied import again answers already_applied and changes nothing", async () => {
  const org = await newOrg();
  const id = await readyImport(org, [spot("1", 0)]);
  await apply(id);
  expect(await apply(id)).toMatchObject({ outcome: "already_applied" });
  expect(await auditOf(id)).toHaveLength(1);
  expect(await apply("00000000-0000-7000-8000-000000000000")).toEqual({ outcome: "not_found" });
});

test("drainsStamp changes after an apply inserts drains and after it updates one", async () => {
  const org = await newOrg();
  const empty = await drainsStamp(t!.db, org.organizationId);
  await apply(await readyImport(org, [spot("1", 0)]));
  const inserted = await drainsStamp(t!.db, org.organizationId);
  expect(inserted).not.toBe(empty);
  await apply(await readyImport(org, [spot("1", 0, "ander type")]));
  expect(await drainsStamp(t!.db, org.organizationId)).not.toBe(inserted);
});

test("two imports applied in turn: the second is outdated, goes back to preparing and is queued", async () => {
  const org = await newOrg();
  const a = await readyImport(org, [spot("1", 0)]);
  const b = await readyImport(org, [spot("2", 10)]);
  await apply(a);
  jobs.length = 0;
  const result = await apply(b);
  expect(result).toMatchObject({
    outcome: "outdated",
    drainImport: {
      status: "preparing",
      streetsReadyAt: null,
      newCount: null,
      overviewDrainsStamp: null,
    },
  });
  expect(jobs).toEqual([{ drainImportId: b }]);
  expect(result.outcome === "outdated" && result.drainImport.readyAt).toBeNull();
  expect(await drainsOf(org.organizationId)).toHaveLength(1);
  await buildDrainImportOverview(t!.db, b, { queueMail: noMail });
  expect(await apply(b)).toMatchObject({ outcome: "applied" });
  expect(await drainsOf(org.organizationId)).toHaveLength(2);
});

test("two applies at the same moment insert the drains once", async () => {
  const org = await newOrg();
  const id = await readyImport(org, [spot("1", 0), spot("2", 10)]);
  const results = await Promise.all([apply(id), apply(id)]);
  expect(results.map((r) => r.outcome).sort()).toEqual(["already_applied", "applied"]);
  expect(await drainsOf(org.organizationId)).toHaveLength(2);
  expect(await auditOf(id)).toHaveLength(1);
});

test("a transect saved after the overview makes the import outdated, and nothing changes", async () => {
  const org = await newOrg();
  await apply(await readyImport(org, [spot("1", 0), spot("2", 10)]));
  const stored = await drainsOf(org.organizationId);
  const id2 = stored.find((d) => d.municipalId === "2")!.id;
  // Drain 2 moves 30 m north: off a line along the drains, so the overview would warn.
  const north = [...spot("2", 10)] as [string, number, number, string];
  north[2] += 30 / 111_195;
  const moved = await readyImport(org, [spot("1", 0), north]);
  expect((await listDrainImportRows(t!.db, { drainImportId: moved, filter: "all" })).rows).toEqual(
    expect.arrayContaining([expect.objectContaining({ municipalId: "2", noLongerAlong: [] })]),
  );

  const group = await createWorkingGroup(
    t!.db,
    {
      organizationId: org.organizationId,
      name: "Noord",
      city: "Voorbeeldstad",
      coordinatorEmail: `apply-c-${orgCounter}@example.test`,
    },
    { kind: "system" },
  );
  const ends = [
    { longitude: LON, latitude: 52.1 },
    { longitude: LON + 10 / 70000, latitude: 52.1 },
  ];
  const { transectId } = await createTransect(
    t!.db,
    {
      organizationId: org.organizationId,
      workingGroupId: group.id,
      kind: "drain",
      name: "Langs de putten",
      active: true,
      route: {
        waypoints: { type: "MultiPoint", coordinates: ends.map((p) => [p.longitude, p.latitude]) },
        line: buildTestLine(ends),
        drainIds: stored.map((d) => d.id),
      },
    },
    { kind: "system" },
  );

  jobs.length = 0;
  expect(await apply(moved)).toMatchObject({
    outcome: "outdated",
    drainImport: { status: "preparing" },
  });
  expect(jobs).toEqual([{ drainImportId: moved }]);
  expect((await drainsOf(org.organizationId)).find((d) => d.id === id2)!.location.y).toBe(52.1);

  await buildDrainImportOverview(t!.db, moved, { queueMail: noMail });
  expect((await listDrainImportRows(t!.db, { drainImportId: moved, filter: "all" })).rows).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        municipalId: "2",
        noLongerAlong: [{ transectId, name: "Langs de putten" }],
      }),
    ]),
  );
  expect(await apply(moved)).toMatchObject({ outcome: "applied" });
});

test("an import that is not ready cannot be applied; a discarded one is closed", async () => {
  const org = await newOrg();
  const created = await createDrainImport(
    t!.db,
    { ...org, fileName: "p.geojson", file: file([spot("1", 0)]), srid: 4326 },
    { queueDrainImport },
  );
  if (created.outcome !== "created") throw new Error("not created");
  const id = created.drainImport.id;
  expect(await apply(id)).toMatchObject({ outcome: "not_ready" });
  await t!.db.update(drainImports).set({ status: "failed" }).where(eq(drainImports.id, id));
  expect(await apply(id)).toMatchObject({ outcome: "not_ready" });
  await discardDrainImport(t!.db, id);
  expect(await apply(id)).toMatchObject({ outcome: "closed" });
  expect(await drainsOf(org.organizationId)).toHaveLength(0);
});

test("discarding deletes the rows and the file, and is safe to repeat", async () => {
  const org = await newOrg();
  const id = await readyImport(org, [spot("1", 0)]);
  expect(await discardDrainImport(t!.db, id)).toMatchObject({
    outcome: "discarded",
    drainImport: { status: "discarded" },
  });
  expect(
    await t!.db.select().from(drainImportRows).where(eq(drainImportRows.drainImportId, id)),
  ).toEqual([]);
  const [row] = await t!.db.select().from(drainImports).where(eq(drainImports.id, id));
  expect(row!.fileGzip).toBeNull();
  expect(await discardDrainImport(t!.db, id)).toMatchObject({ outcome: "unchanged" });
  const applied = await readyImport(org, [spot("9", 0)]);
  await apply(applied);
  expect(await discardDrainImport(t!.db, applied)).toMatchObject({ outcome: "closed" });
  expect(await discardDrainImport(t!.db, "00000000-0000-7000-8000-000000000000")).toEqual({
    outcome: "not_found",
  });
});

test("retrying a failed import queues it again", async () => {
  const org = await newOrg();
  const id = await readyImport(org, [spot("1", 0)]);
  const retry = () => retryDrainImport(t!.db, id, { queueDrainImport });
  jobs.length = 0;
  expect(await retry()).toMatchObject({ outcome: "unchanged" });
  await t!.db
    .update(drainImports)
    .set({
      status: "failed",
      failedAt: new Date(),
      streetsReadyAt: new Date(),
      errorLogGzip: gzipSync("log"),
    })
    .where(eq(drainImports.id, id));
  expect(await getDrainImportErrorLog(t!.db, id)).toBe("log");
  expect(await retry()).toMatchObject({
    outcome: "queued",
    drainImport: { status: "preparing", failedAt: null, streetsReadyAt: null },
  });
  expect(jobs).toEqual([{ drainImportId: id }]);
  expect(await getDrainImportErrorLog(t!.db, id)).toBeNull();
  expect(await retry()).toMatchObject({ outcome: "unchanged" });
  await discardDrainImport(t!.db, id);
  expect(await retry()).toMatchObject({ outcome: "closed" });
  expect(
    await retryDrainImport(t!.db, "00000000-0000-7000-8000-000000000000", { queueDrainImport }),
  ).toEqual({
    outcome: "not_found",
  });
});

test("an overview older than 7 days expires; an applied import never does", async () => {
  const org = await newOrg();
  const old = await readyImport(org, [spot("1", 0)]);
  const fresh = await readyImport(org, [spot("2", 10)]);
  const kept = await readyImport(org, [spot("3", 20)]);
  await apply(kept);
  const eightDays = new Date(Date.now() - 8 * 24 * 3600 * 1000);
  await t!.db.update(drainImports).set({ readyAt: eightDays }).where(eq(drainImports.id, old));
  await t!.db.update(drainImports).set({ readyAt: eightDays }).where(eq(drainImports.id, kept));
  expect(await expireDrainImports(t!.db, new Date())).toBeGreaterThanOrEqual(1);
  expect((await getDrainImport(t!.db, old))!.status).toBe("expired");
  expect((await getDrainImport(t!.db, fresh))!.status).toBe("ready");
  expect((await getDrainImport(t!.db, kept))!.status).toBe("applied");
  expect(
    await t!.db.select().from(drainImportRows).where(eq(drainImportRows.drainImportId, old)),
  ).toEqual([]);
  const [row] = await t!.db.select().from(drainImports).where(eq(drainImports.id, old));
  expect(row!.fileGzip).toBeNull();
  expect(await expireDrainImports(t!.db, new Date())).toBe(0);
});

test("expiry boundary: exactly 7 days waits, older failed and preparing imports expire", async () => {
  const org = await newOrg();
  const create = async (spots: Parameters<typeof file>[0]) => {
    const created = await createDrainImport(
      t!.db,
      { ...org, fileName: "p.geojson", file: file(spots), srid: 4326 },
      { queueDrainImport },
    );
    if (created.outcome !== "created") throw new Error("not created");
    return created.drainImport.id;
  };
  const now = new Date();
  const days = (n: number) => new Date(now.getTime() - n * 24 * 3600 * 1000);
  const setAge = (id: string, at: Date) =>
    t!.db.update(drainImports).set({ readyAt: null, createdAt: at }).where(eq(drainImports.id, id));
  const exact = await readyImport(org, [spot("1", 0)]);
  await t!.db
    .update(drainImports)
    .set({ readyAt: days(7) })
    .where(eq(drainImports.id, exact));
  const failed = await create([spot("2", 10)]);
  await failDrainImport(t!.db, failed, { queueMail: noMail, errorLog: '{"msg":"x"}\n' });
  expect(await getDrainImportErrorLog(t!.db, failed)).toBe('{"msg":"x"}\n');
  await setAge(failed, days(8));
  const preparing = await create([spot("3", 20)]);
  await setAge(preparing, days(8));
  await expireDrainImports(t!.db, now);
  expect((await getDrainImport(t!.db, exact))!.status).toBe("ready");
  expect((await getDrainImport(t!.db, failed))!.status).toBe("expired");
  expect(await getDrainImportErrorLog(t!.db, failed)).toBeNull();
  expect((await getDrainImport(t!.db, preparing))!.status).toBe("expired");
});

test("importTestDrains stores drains through a real import", async () => {
  const org = await newOrg();
  const result = await importTestDrains(t!.db, {
    ...org,
    drains: [
      { municipalId: "a", longitude: LON, latitude: 52.1 },
      { municipalId: "b", longitude: LON + 0.0001, latitude: 52.1, type: "kolk" },
    ],
  });
  expect(result.drainIds).toHaveLength(2);
  expect((await drainsOf(org.organizationId)).map((d) => d.createdByImportId)).toEqual([
    result.drainImportId,
    result.drainImportId,
  ]);
});

test("the rows keep the old type after the import is applied", async () => {
  const org = await newOrg();
  await apply(await readyImport(org, [spot("1", 0), spot("2", 10), spot("3", 20)]));
  const next = await readyImport(org, [spot("1", 0, "nieuw type"), spot("2", 10), spot("4", 30)]);
  await apply(next);
  const rows = await listDrainImportRows(t!.db, { drainImportId: next, filter: "all" });
  const by = (m: string) => rows.rows.find((r) => r.municipalId === m)!;
  expect(by("1")).toMatchObject({ typeFrom: "kolk", typeTo: "nieuw type" });
  expect(by("2")).toMatchObject({ typeFrom: "kolk", typeTo: "kolk" });
  expect(by("3")).toMatchObject({ change: "missing", typeFrom: "kolk" });
  expect(by("4")).toMatchObject({ change: "new", typeFrom: null });
});

test("the rows page by cursor in natural order of the municipal number", async () => {
  const org = await newOrg();
  const id = await readyImport(org, [
    spot("10", 0),
    spot("2", 10),
    spot("1", 20),
    spot("20", 30),
    spot("3", 40),
  ]);
  const seen: string[] = [];
  let cursor: string | undefined;
  do {
    const page = await listDrainImportRows(t!.db, {
      drainImportId: id,
      filter: "all",
      cursor,
      pageSize: 2,
    });
    seen.push(...page.rows.map((r) => r.municipalId));
    cursor = page.nextCursor ?? undefined;
  } while (cursor);
  expect(seen).toEqual(["1", "2", "3", "10", "20"]);
});
