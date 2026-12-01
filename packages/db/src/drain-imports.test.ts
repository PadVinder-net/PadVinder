import { gunzipSync } from "node:zlib";
import { count, eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, expect, test } from "vitest";
import { createTestDatabase, type TestDatabase } from "./testing";
import { createOrganization } from "./admin";
import type { DrainImportJob } from "./drain-import-jobs";
import { createDrainImport, getDrainImport, transformToWgs84 } from "./drain-imports";
import { drainsStamp, organizationExists } from "./drains-lock";
import { drainImportRows, drainImports } from "./schema";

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
  const r = await t!.db.execute<{ d: number }>(sql`
    select st_distance(
      st_setsrid(st_makepoint(${a.longitude}, ${a.latitude}), 4326)::geography,
      st_setsrid(st_makepoint(${b.longitude}, ${b.latitude}), 4326)::geography) as d`);
  return Number(r.rows[0]!.d);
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

test("drainsStamp is 0: for none and organizationExists tells", async () => {
  expect(await drainsStamp(t!.db, base.organizationId)).toBe("0:");
  expect(await organizationExists(t!.db, base.organizationId)).toBe(true);
  expect(await organizationExists(t!.db, "0198f9c0-0000-7000-8000-000000000000")).toBe(false);
});
