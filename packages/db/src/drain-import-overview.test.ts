import { eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, expect, test } from "vitest";
import { createTestDatabase, type TestDatabase } from "./testing";
import { createOrganization, createWorkingGroup } from "./admin";
import {
  buildDrainImportOverview,
  failDrainImport,
  markDrainImportStreetsReady,
} from "./drain-import-overview";
import { createDrainImport, getDrainImport } from "./drain-imports";
import { drainsStamp } from "./drains-lock";
import type { MailJob } from "./mail-jobs";
import { drainImportRows, drainImports, drains } from "./schema";
import { distanceM } from "./sql";
import { importTestDrains } from "./drains-testing";
import { createTransect } from "./transects";
import { buildTestLine } from "./transects-testing";
import { listDrainImportRows } from "./drain-import-rows";
import { cellOf } from "./street-network/cells";
import { storeStreetNetwork } from "./street-network/store";

let t: TestDatabase | undefined;
let counter = 0;
let jobs: MailJob[] = [];
const queueMail = async (_tx: unknown, job: MailJob) => {
  jobs.push(job);
};
const queueDrainImport = async () => {};

// One degree of latitude is about 111195 m on the sphere PostGIS uses for geography.
const M = 1 / 111195;
const LON = 5.1741;
const STREET_LAT = 52.032;

beforeAll(async () => {
  t = await createTestDatabase();
  const node = (id: number, longitude: number, latitude: number) => ({ id, longitude, latitude });
  await storeStreetNetwork(t.db, {
    response: {
      ways: [
        {
          id: 1,
          highway: "residential",
          name: "Esdoornlaan",
          nodes: [node(11, 5.172, STREET_LAT), node(12, 5.176, STREET_LAT)],
        },
        {
          id: 2,
          highway: "footway",
          name: null,
          nodes: [node(21, 5.172, STREET_LAT + 30 * M), node(22, 5.176, STREET_LAT + 30 * M)],
        },
      ],
      addresses: [
        {
          osmType: "node",
          osmId: 1,
          street: "Esdoornlaan",
          houseNumber: "14",
          longitude: LON,
          latitude: 52.03205,
        },
      ],
    },
    cells: [cellOf({ longitude: LON, latitude: STREET_LAT })],
    source: "test",
  });
});
afterAll(async () => {
  await t?.drop();
});
beforeEach(() => {
  jobs = [];
});

type Spot = { id: string | number; lon: number; lat: number; type?: string };

async function newOrganization() {
  counter += 1;
  const org = await createOrganization(
    t!.db,
    { name: `Overview ${counter}`, adminEmail: `overview-${counter}@example.test` },
    { kind: "system" },
  );
  return { organizationId: org.id, createdBy: org.adminUserId };
}

/** Stored drains, made with SQL through an applied import, original coordinates equal to place. */
async function storeDrains(org: Awaited<ReturnType<typeof newOrganization>>, spots: Spot[]) {
  const [applied] = await t!.db
    .insert(drainImports)
    .values({
      ...org,
      fileName: "oud.geojson",
      fileSizeBytes: 1,
      srid: 4326,
      sridSource: "form",
      status: "applied",
      rowCount: spots.length,
    })
    .returning({ id: drainImports.id });
  for (const spot of spots) {
    await t!.db.insert(drains).values({
      organizationId: org.organizationId,
      municipalId: String(spot.id),
      location: { x: spot.lon, y: spot.lat },
      originalX: spot.lon,
      originalY: spot.lat,
      originalSrid: 4326,
      type: spot.type ?? "kolk",
      street: "Oude straat",
      houseNumber: "1",
      distanceToStreetM: 2,
      createdByImportId: applied!.id,
    });
  }
}

async function upload(org: Awaited<ReturnType<typeof newOrganization>>, spots: Spot[]) {
  const file = Buffer.from(
    JSON.stringify({
      type: "FeatureCollection",
      features: spots.map((s) => ({
        type: "Feature",
        properties: { id: s.id, type: s.type ?? "kolk" },
        geometry: { type: "Point", coordinates: [s.lon, s.lat] },
      })),
    }),
  );
  const result = await createDrainImport(
    t!.db,
    { ...org, fileName: "putten.geojson", file, srid: 4326 },
    { queueDrainImport },
  );
  if (result.outcome !== "created") throw new Error(`upload failed: ${result.outcome}`);
  return result.drainImport.id;
}

const rowsOf = (id: string) =>
  t!.db
    .select()
    .from(drainImportRows)
    .where(eq(drainImportRows.drainImportId, id))
    .orderBy(drainImportRows.municipalId);

const south = (meters: number) => STREET_LAT - meters * M;

test("a new drain gets its street, the house number nearby, and its distance", async () => {
  const org = await newOrganization();
  const id = await upload(org, [{ id: "1", lon: LON, lat: south(3) }]);
  await buildDrainImportOverview(t!.db, id, { queueMail });
  const [row] = await rowsOf(id);
  expect(row).toMatchObject({
    municipalId: "1",
    change: "new",
    street: "Esdoornlaan",
    houseNumber: "14",
    farFromStreet: false,
  });
  expect(row!.distanceToStreetM).toBeCloseTo(3, 0);
});

test("a drain on the nameless path takes the named street within 50 m", async () => {
  const org = await newOrganization();
  const id = await upload(org, [{ id: "1", lon: LON, lat: STREET_LAT + 30 * M }]);
  await buildDrainImportOverview(t!.db, id, { queueMail });
  const [row] = await rowsOf(id);
  expect(row).toMatchObject({ street: "Esdoornlaan", houseNumber: "14", farFromStreet: false });
  expect(row!.distanceToStreetM).toBeCloseTo(0, 0);
});

test("a drain 40 m from every way is far from a street", async () => {
  const org = await newOrganization();
  const id = await upload(org, [{ id: "1", lon: LON, lat: south(40) }]);
  await buildDrainImportOverview(t!.db, id, { queueMail });
  const [row] = await rowsOf(id);
  expect(row).toMatchObject({ farFromStreet: true });
  expect((await getDrainImport(t!.db, id))!.farFromStreetCount).toBe(1);
});

test("a changed type is a change; the same type and place is unchanged", async () => {
  const org = await newOrganization();
  await storeDrains(org, [
    { id: "1", lon: LON, lat: south(3), type: "kolk" },
    { id: "2", lon: LON, lat: south(3), type: "kolk" },
  ]);
  const id = await upload(org, [
    { id: "1", lon: LON, lat: south(3), type: "kolk 300x500" },
    { id: "2", lon: LON, lat: south(3), type: "kolk" },
  ]);
  await buildDrainImportOverview(t!.db, id, { queueMail });
  const [one, two] = await rowsOf(id);
  expect(one).toMatchObject({ change: "changed", typeChanged: true, movedM: null });
  expect(two).toMatchObject({ change: "unchanged", typeChanged: false });
  // Not a new place: street and house number are the drain's own.
  expect(one).toMatchObject({ street: "Oude straat", houseNumber: "1", farFromStreet: false });
});

test("a move of 4 m is a change with its old place; 0.3 m is unchanged", async () => {
  const org = await newOrganization();
  await storeDrains(org, [
    { id: "1", lon: LON, lat: south(3) },
    { id: "2", lon: LON, lat: south(3) },
  ]);
  const id = await upload(org, [
    { id: "1", lon: LON, lat: south(3) + 4 * M },
    { id: "2", lon: LON, lat: south(3) + 0.3 * M },
  ]);
  await buildDrainImportOverview(t!.db, id, { queueMail });
  const [moved, still] = await rowsOf(id);
  expect(moved).toMatchObject({ change: "changed", street: "Esdoornlaan" });
  expect(moved!.movedM).toBeCloseTo(4, 0);
  expect(moved!.previousLocation!.y).toBeCloseTo(south(3), 6);
  expect(still).toMatchObject({ change: "unchanged", movedM: null, previousLocation: null });
});

test("type_changed, moved_m and far_from_street are generated: SQL cannot write them", async () => {
  const org = await newOrganization();
  await storeDrains(org, [{ id: "1", lon: LON, lat: south(3) }]);
  const id = await upload(org, [{ id: "1", lon: LON, lat: south(3) + 4 * M, type: "kolk 2" }]);
  await buildDrainImportOverview(t!.db, id, { queueMail });
  const writes = [
    ["type_changed", { typeChanged: true }],
    ["moved_m", { movedM: 1 }],
    ["far_from_street", { farFromStreet: true }],
  ] as const;
  for (const [column, set] of writes) {
    // The schema's types leave generated columns out of `set`; the database is what refuses.
    const refused = await t!.db
      .update(drainImportRows)
      .set(set as never)
      .where(eq(drainImportRows.drainImportId, id))
      .then(
        () => undefined,
        (error: Error) => error,
      );
    // Drizzle's message holds the query; PostgreSQL's own is the cause.
    expect((refused?.cause as Error | undefined)?.message).toMatch(
      new RegExp(`column "${column}" can only be updated to DEFAULT`),
    );
  }
  const [row] = await rowsOf(id);
  expect(row).toMatchObject({ typeChanged: true });
  // The generated distance is the measured one, on geography.
  const [measured] = await t!.db
    .select({ d: distanceM(drainImportRows.previousLocation, drainImportRows.location) })
    .from(drainImportRows)
    .where(eq(drainImportRows.drainImportId, id));
  expect(row!.movedM).toBe(measured!.d);
  expect(row!.movedM).toBeCloseTo(4, 0);
});

test("identical original coordinates are unchanged even when the stored location differs", async () => {
  const org = await newOrganization();
  await storeDrains(org, [{ id: "1", lon: LON, lat: south(3) }]);
  await t!.db
    .update(drains)
    .set({ location: { x: LON, y: south(6) } })
    .where(eq(drains.organizationId, org.organizationId));
  const id = await upload(org, [{ id: "1", lon: LON, lat: south(3) }]);
  await buildDrainImportOverview(t!.db, id, { queueMail });
  const [row] = await rowsOf(id);
  expect(row).toMatchObject({ change: "unchanged", movedM: null, previousLocation: null });
});

test("an ID given as a number matches the stored text ID", async () => {
  const org = await newOrganization();
  await storeDrains(org, [{ id: "123", lon: LON, lat: south(3) }]);
  const id = await upload(org, [{ id: 123, lon: LON, lat: south(3) }]);
  await buildDrainImportOverview(t!.db, id, { queueMail });
  const [row] = await rowsOf(id);
  expect(row).toMatchObject({ municipalId: "123", change: "unchanged" });
});

test("a drain missing from the file is listed as missing and kept", async () => {
  const org = await newOrganization();
  await storeDrains(org, [
    { id: "1", lon: LON, lat: south(3) },
    { id: "2", lon: LON, lat: south(5) },
  ]);
  const id = await upload(org, [{ id: "1", lon: LON, lat: south(3) }]);
  await buildDrainImportOverview(t!.db, id, { queueMail });
  const rows = await rowsOf(id);
  expect(rows).toHaveLength(2);
  expect(rows[1]).toMatchObject({
    municipalId: "2",
    change: "missing",
    featureIndex: null,
    street: "Oude straat",
    type: "kolk",
  });
  expect(rows[1]!.drainId).not.toBeNull();
  const stored = await t!.db
    .select()
    .from(drains)
    .where(eq(drains.organizationId, org.organizationId));
  expect(stored).toHaveLength(2);
  // A second run replaces the missing rows instead of doubling them.
  await t!.db.update(drainImports).set({ status: "preparing" }).where(eq(drainImports.id, id));
  await buildDrainImportOverview(t!.db, id, { queueMail });
  expect(await rowsOf(id)).toHaveLength(2);
});

test("the overview marks the import ready, counts, stamps and queues the ready mail", async () => {
  const org = await newOrganization();
  await storeDrains(org, [
    { id: "1", lon: LON, lat: south(3) },
    { id: "2", lon: LON, lat: south(3), type: "kolk" },
    { id: "3", lon: LON, lat: south(3) },
  ]);
  const id = await upload(org, [
    { id: "1", lon: LON, lat: south(3) },
    { id: "2", lon: LON, lat: south(3), type: "ander" },
    { id: "4", lon: LON, lat: south(40) },
  ]);
  expect(await buildDrainImportOverview(t!.db, id, { queueMail })).toBe("ready");
  const record = (await getDrainImport(t!.db, id))!;
  expect(record).toMatchObject({
    status: "ready",
    newCount: 1,
    changedCount: 1,
    unchangedCount: 1,
    missingCount: 1,
    farFromStreetCount: 1,
    overviewDrainsStamp: await drainsStamp(t!.db, org.organizationId),
  });
  expect(record.readyAt).toEqual(record.updatedAt);
  expect(jobs).toEqual([{ kind: "drain-import-ready", drainImportId: id }]);
});

test("an import that is not preparing is skipped and queues nothing", async () => {
  const org = await newOrganization();
  const id = await upload(org, [{ id: "1", lon: LON, lat: south(3) }]);
  await t!.db.update(drainImports).set({ status: "discarded" }).where(eq(drainImports.id, id));
  expect(await buildDrainImportOverview(t!.db, id, { queueMail })).toBe("skipped");
  expect(jobs).toEqual([]);
  expect((await rowsOf(id))[0]!.change).toBeNull();
});

test("markDrainImportStreetsReady sets the moment while preparing", async () => {
  const org = await newOrganization();
  const id = await upload(org, [{ id: "1", lon: LON, lat: south(3) }]);
  await markDrainImportStreetsReady(t!.db, id);
  const record = (await getDrainImport(t!.db, id))!;
  expect(record.streetsReadyAt).toBeInstanceOf(Date);
  expect(record.status).toBe("preparing");
});

test("failDrainImport marks it failed and queues the failed mail once", async () => {
  const org = await newOrganization();
  const id = await upload(org, [{ id: "1", lon: LON, lat: south(3) }]);
  expect(await failDrainImport(t!.db, id, { queueMail })).toBe("failed");
  expect(await failDrainImport(t!.db, id, { queueMail })).toBe("skipped");
  const record = (await getDrainImport(t!.db, id))!;
  expect(record).toMatchObject({ status: "failed" });
  expect(record.failedAt).toBeInstanceOf(Date);
  expect(jobs).toEqual([{ kind: "drain-import-failed", drainImportId: id }]);
});

test("another organization's drain with the same municipal ID is not this one's: new, and not missing", async () => {
  const other = await newOrganization();
  await importTestDrains(t!.db, {
    ...other,
    drains: [{ municipalId: "1", longitude: LON, latitude: south(3) }],
  });
  const org = await newOrganization();
  const id = await upload(org, [{ id: "1", lon: LON, lat: south(3) }]);
  await buildDrainImportOverview(t!.db, id, { queueMail });
  const rows = await rowsOf(id);
  expect(rows).toHaveLength(1);
  expect(rows[0]).toMatchObject({ municipalId: "1", change: "new", drainId: null });
  expect((await getDrainImport(t!.db, id))!).toMatchObject({ newCount: 1, missingCount: 0 });
});

test("with no street segment near, the distance is null and the drain is far from a street", async () => {
  const org = await newOrganization();
  const id = await upload(org, [{ id: "1", lon: 6.9, lat: 53.2 }]);
  await buildDrainImportOverview(t!.db, id, { queueMail });
  const [row] = await rowsOf(id);
  expect(row).toMatchObject({ change: "new", street: null, farFromStreet: true });
  expect(row!.distanceToStreetM).toBeNull();
});

test("a moved drain that leaves a transect's line says which transect", async () => {
  const org = await newOrganization();
  const { drainIds } = await importTestDrains(t!.db, {
    ...org,
    drains: [
      { municipalId: "VBS-1", longitude: LON, latitude: south(3) },
      { municipalId: "VBS-2", longitude: LON + 0.0005, latitude: south(3) },
    ],
  });
  const group = await createWorkingGroup(
    t!.db,
    {
      organizationId: org.organizationId,
      name: "Noord",
      city: "Voorbeeldstad",
      coordinatorEmail: `overview-c-${counter}@example.test`,
    },
    { kind: "system" },
  );
  const line = buildTestLine([
    { longitude: 5.173, latitude: STREET_LAT },
    { longitude: 5.1755, latitude: STREET_LAT },
  ]);
  const { transectId } = await createTransect(
    t!.db,
    {
      organizationId: org.organizationId,
      workingGroupId: group.id,
      kind: "drain",
      name: "Esdoornlaan",
      active: false,
      route: {
        waypoints: {
          type: "MultiPoint",
          coordinates: [
            [5.173, STREET_LAT],
            [5.1755, STREET_LAT],
          ],
        },
        line,
        drainIds,
      },
    },
    { kind: "user", userId: org.createdBy },
  );
  const id = await upload(org, [
    { id: "VBS-1", lon: LON, lat: south(3) + 25 * M },
    { id: "VBS-2", lon: LON + 0.0005, lat: south(3) + 4 * M },
  ]);
  await buildDrainImportOverview(t!.db, id, { queueMail });
  const { rows } = await listDrainImportRows(t!.db, { drainImportId: id, filter: "all" });
  expect(rows.map((r) => [r.municipalId, r.noLongerAlong])).toEqual([
    ["VBS-1", [{ transectId, name: "Esdoornlaan" }]],
    ["VBS-2", []],
  ]);
});
