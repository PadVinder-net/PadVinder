import { and, eq, inArray } from "drizzle-orm";
import { afterAll, beforeAll, expect, test } from "vitest";
import { createTestDatabase, type TestDatabase } from "./testing";
import { createOrganization, createWorkingGroup } from "./admin";
import { createDrainImport } from "./drain-imports";
import { listDrainImportMap, listDrainImportRows } from "./drain-import-rows";
import { getDrain, listDrainMapPoints, listDrains, listDrainsForDownload } from "./drains";
import { importTestDrains } from "./drains-testing";
import { InvalidCursorError, decodeOrderCursor, encodeOrderCursor } from "./order-cursor";
import { drainImportRows, drains, transects } from "./schema";
import { createTransect } from "./transects";
import { buildTestLine } from "./transects-testing";

let t: TestDatabase | undefined;
let org: { id: string; adminUserId: string };
let other: { id: string; adminUserId: string };

beforeAll(async () => {
  t = await createTestDatabase();
  org = await createOrganization(
    t.db,
    { name: "Reads een", adminEmail: "reads-1@example.test" },
    { kind: "system" },
  );
  other = await createOrganization(
    t.db,
    { name: "Reads twee", adminEmail: "reads-2@example.test" },
    { kind: "system" },
  );
  await importTestDrains(t.db, {
    organizationId: org.id,
    createdBy: org.adminUserId,
    drains: Array.from({ length: 120 }, (_, i) => ({
      municipalId: `P-${i + 1}`,
      longitude: 6.89 + i * 0.0001,
      latitude: 52.22,
    })),
  });
  await importTestDrains(t.db, {
    organizationId: other.id,
    createdBy: other.adminUserId,
    drains: [{ municipalId: "X-1", longitude: 6.9, latitude: 52.23 }],
  });
});
afterAll(async () => {
  await t?.drop();
});

test("pages of 50 in natural order, without skipping or repeating", async () => {
  const pages = [];
  let cursor: string | undefined;
  do {
    const page = await listDrains(t!.db, {
      organizationId: org.id,
      filter: "all",
      cursor,
      pageSize: 50,
    });
    pages.push(page);
    cursor = page.nextCursor ?? undefined;
  } while (cursor);
  expect(pages.map((p) => p.drains.length)).toEqual([50, 50, 20]);
  const ids = pages.flatMap((p) => p.drains.map((d) => d.municipalId));
  expect(ids.slice(0, 3)).toEqual(["P-1", "P-2", "P-3"]);
  expect(ids[119]).toBe("P-120");
  expect(new Set(ids).size).toBe(120);
  expect(pages[0]!.organizationCount).toBe(120);
});

test("searches the number and the street, and counts the matches and the organization", async () => {
  const byNumber = await listDrains(t!.db, {
    organizationId: org.id,
    search: "p-12",
    filter: "all",
  });
  expect(byNumber.matchingCount).toBe(2); // P-12 and P-120
  expect(byNumber.organizationCount).toBe(120);
  await t!.db.update(drains).set({ street: "Kerkstraat" }).where(eq(drains.municipalId, "P-7"));
  const byStreet = await listDrains(t!.db, {
    organizationId: org.id,
    search: "kerk",
    filter: "all",
  });
  expect(byStreet.drains.map((d) => d.municipalId)).toEqual(["P-7"]);
});

test("a search with % matches a literal percent sign only", async () => {
  await t!.db.update(drains).set({ street: "100% Laan" }).where(eq(drains.municipalId, "P-8"));
  const hit = await listDrains(t!.db, { organizationId: org.id, search: "%", filter: "all" });
  expect(hit.drains.map((d) => d.municipalId)).toEqual(["P-8"]);
  const underscore = await listDrains(t!.db, {
    organizationId: org.id,
    search: "_",
    filter: "all",
  });
  expect(underscore.matchingCount).toBe(0);
});

test("the far filter keeps drains far from a street; the map gets every match", async () => {
  await t!.db.update(drains).set({ distanceToStreetM: 3 }).where(eq(drains.organizationId, org.id));
  await t!.db
    .update(drains)
    .set({ distanceToStreetM: 40 })
    .where(inArray(drains.municipalId, ["P-1", "P-2"]));
  const far = await listDrains(t!.db, { organizationId: org.id, filter: "farFromStreet" });
  expect(far.drains.map((d) => d.municipalId)).toEqual(["P-1", "P-2"]);
  expect(far.matchingCount).toBe(2);
  const map = await listDrainMapPoints(t!.db, { organizationId: org.id, filter: "all" });
  expect(map).toHaveLength(120);
  expect(map[0]).toMatchObject({ municipalId: "P-1", farFromStreet: true });
  expect(typeof map[0]!.longitude).toBe("number");
  const farMap = await listDrainMapPoints(t!.db, {
    organizationId: org.id,
    filter: "farFromStreet",
  });
  expect(farMap).toHaveLength(2);
});

test("never lists a drain of another organization", async () => {
  const all = await listDrains(t!.db, { organizationId: other.id, filter: "all" });
  expect(all.drains.map((d) => d.municipalId)).toEqual(["X-1"]);
  const map = await listDrainMapPoints(t!.db, {
    organizationId: other.id,
    search: "P-",
    filter: "all",
  });
  expect(map).toEqual([]);
  const one = await getDrain(t!.db, all.drains[0]!.id);
  expect(one).toMatchObject({ municipalId: "X-1", organizationId: other.id });
  expect(one!.location.longitude).toBeCloseTo(6.9, 5);
  expect(await getDrain(t!.db, "019a0000-0000-7000-8000-000000000000")).toBeNull();
});

test("an import's rows filter by change and by far from a street; the map holds the old place of a move", async () => {
  const features = ["A-1", "A-2", "A-10"].map((id, i) => ({
    type: "Feature",
    properties: { id },
    geometry: { type: "Point", coordinates: [6.9 + i * 0.001, 52.24] },
  }));
  const created = await createDrainImport(
    t!.db,
    {
      organizationId: org.id,
      createdBy: org.adminUserId,
      fileName: "a.geojson",
      file: Buffer.from(JSON.stringify({ type: "FeatureCollection", features })),
      srid: 4326,
    },
    { queueDrainImport: async () => {} },
  );
  if (created.outcome !== "created") throw new Error("not created");
  const drainImportId = created.drainImport.id;
  await t!.db
    .update(drainImportRows)
    .set({ change: "new", distanceToStreetM: 3 })
    .where(eq(drainImportRows.municipalId, "A-1"));
  await t!.db
    .update(drainImportRows)
    .set({ change: "changed", previousLocation: { x: 6.5, y: 52.0 } })
    .where(
      and(eq(drainImportRows.municipalId, "A-2"), eq(drainImportRows.drainImportId, drainImportId)),
    );
  await t!.db
    .update(drainImportRows)
    .set({ change: "new", distanceToStreetM: 3 })
    .where(eq(drainImportRows.municipalId, "A-10"));

  const all = await listDrainImportRows(t!.db, { drainImportId, filter: "all" });
  expect(all.rows.map((r) => r.municipalId)).toEqual(["A-1", "A-2", "A-10"]);
  const news = await listDrainImportRows(t!.db, { drainImportId, filter: "new" });
  expect(news.rows.map((r) => r.municipalId)).toEqual(["A-1", "A-10"]);
  const far = await listDrainImportRows(t!.db, { drainImportId, filter: "farFromStreet" });
  expect(far.rows.map((r) => r.municipalId)).toEqual(["A-2"]);
  const paged = await listDrainImportRows(t!.db, { drainImportId, filter: "all", pageSize: 2 });
  expect(paged.rows).toHaveLength(2);
  const next = await listDrainImportRows(t!.db, {
    drainImportId,
    filter: "all",
    pageSize: 2,
    cursor: paged.nextCursor!,
  });
  expect(next.rows.map((r) => r.municipalId)).toEqual(["A-10"]);
  expect(next.nextCursor).toBeNull();

  const map = await listDrainImportMap(t!.db, { drainImportId, filter: "changed" });
  expect(map).toHaveLength(1);
  expect(map[0]).toMatchObject({ municipalId: "A-2", change: "changed" });
  expect(map[0]!.previous!.longitude).toBeCloseTo(6.5, 5);
  const newMap = await listDrainImportMap(t!.db, { drainImportId, filter: "new" });
  expect(newMap.every((c) => c.previous === null)).toBe(true);
  expect(
    await t!.db
      .select()
      .from(drainImportRows)
      .where(eq(drainImportRows.drainImportId, drainImportId)),
  ).toHaveLength(3);
});

test("a cursor that does not decode is refused", async () => {
  const uuid = "019a0000-0000-7000-8000-000000000000";
  expect(decodeOrderCursor(encodeOrderCursor("P-1", uuid))).toEqual({
    municipalId: "P-1",
    id: uuid,
  });
  expect(decodeOrderCursor("not a cursor")).toBeNull();
  expect(decodeOrderCursor(encodeOrderCursor("P\u00001", uuid))).toBeNull();
  expect(
    decodeOrderCursor(Buffer.from(JSON.stringify(["P-1", "x"])).toString("base64url")),
  ).toBeNull();
  expect(decodeOrderCursor(Buffer.from(JSON.stringify(["P-1"])).toString("base64url"))).toBeNull();
  await expect(
    listDrains(t!.db, { organizationId: org.id, filter: "all", cursor: "%%%" }),
  ).rejects.toBeInstanceOf(InvalidCursorError);
  await expect(
    listDrainImportRows(t!.db, { drainImportId: uuid, filter: "all", cursor: "%%%" }),
  ).rejects.toBeInstanceOf(InvalidCursorError);
});

// Drains along a made-up line, for the transect pieces: a1 and a2 on it, a3 on no transect.
async function organizationWithTransects() {
  const created = await createOrganization(
    t!.db,
    { name: `Met trajecten ${Math.random()}`, adminEmail: `tr-${Math.random()}@example.test` },
    { kind: "system" },
  );
  const group = await createWorkingGroup(
    t!.db,
    {
      organizationId: created.id,
      name: "Noord",
      city: "Voorbeeldstad",
      coordinatorEmail: `tr-c-${Math.random()}@example.test`,
    },
    { kind: "system" },
  );
  const { drainIds } = await importTestDrains(t!.db, {
    organizationId: created.id,
    createdBy: created.adminUserId,
    drains: [
      { municipalId: "a1", longitude: 5.1725, latitude: 52.0365 },
      { municipalId: "a2", longitude: 5.1735, latitude: 52.0365 },
      { municipalId: "a3", longitude: 5.1745, latitude: 52.0465 },
    ],
  });
  const line = buildTestLine([
    { longitude: 5.172, latitude: 52.0365 },
    { longitude: 5.176, latitude: 52.0365 },
  ]);
  const make = (name: string, drainIds: string[]) =>
    createTransect(
      t!.db,
      {
        organizationId: created.id,
        workingGroupId: group.id,
        kind: "drain",
        name,
        active: true,
        route: {
          waypoints: {
            type: "MultiPoint",
            coordinates: [
              [5.172, 52.0365],
              [5.176, 52.0365],
            ],
          },
          line,
          drainIds,
        },
      },
      { kind: "user", userId: created.adminUserId },
    );
  return { organizationId: created.id, drainIds, make };
}

test("a drain lists its active transects by name; a switched-off transect does not count", async () => {
  const o = await organizationWithTransects();
  const [a1, a2] = o.drainIds as [string, string, string];
  const beta = await o.make("Beta", [a1, a2]);
  await o.make("Alfa", [a1]);
  const off = await o.make("Gamma", [a1]);
  await t!.db.update(transects).set({ active: false }).where(eq(transects.id, off.transectId));
  const drain = await getDrain(t!.db, a1);
  expect(drain!.transects.map((x) => x.name)).toEqual(["Alfa", "Beta"]);
  expect(drain!.transects[1]).toMatchObject({ id: beta.transectId, color: expect.any(String) });
  const listed = await listDrains(t!.db, { organizationId: o.organizationId, filter: "all" });
  expect(listed.drains.map((d) => d.transects.length)).toEqual([2, 1, 0]);
});

test("not in a transect keeps the drains on no active transect, also on the map", async () => {
  const o = await organizationWithTransects();
  const [a1, a2] = o.drainIds as [string, string, string];
  const first = await o.make("Eerste", [a1]);
  await o.make("Tweede", [a2]);
  await t!.db.update(transects).set({ active: false }).where(eq(transects.id, first.transectId));
  const input = { organizationId: o.organizationId, filter: "notInTransect" as const };
  const listed = await listDrains(t!.db, input);
  expect(listed.drains.map((d) => d.municipalId)).toEqual(["a1", "a3"]);
  expect(listed.matchingCount).toBe(2);
  expect((await listDrainMapPoints(t!.db, input)).map((p) => p.municipalId)).toEqual(["a1", "a3"]);
});

test("a map point has the colour of its first transect, and its street", async () => {
  const o = await organizationWithTransects();
  const [a1] = o.drainIds as [string, string, string];
  const zulu = await o.make("Zulu", [a1]);
  const alfa = await o.make("Alfa", [a1]);
  const colors = await t!.db.select().from(transects).where(eq(transects.id, alfa.transectId));
  expect(zulu.transectId).not.toBe(alfa.transectId);
  const points = await listDrainMapPoints(t!.db, {
    organizationId: o.organizationId,
    filter: "all",
  });
  expect(points[0]).toMatchObject({ municipalId: "a1", transectColor: colors[0]!.color });
  expect(points[0]).toHaveProperty("street");
  expect(points[0]).toHaveProperty("houseNumber");
  expect(points[2]!.transectColor).toBeNull();
});

test("the download names the active transects of each drain", async () => {
  const o = await organizationWithTransects();
  const [a1, a2] = o.drainIds as [string, string, string];
  await o.make("Beta", [a1, a2]);
  await o.make("Alfa", [a1]);
  const rows = await listDrainsForDownload(t!.db, o.organizationId);
  expect(rows.map((r) => r.transectNames)).toEqual([["Alfa", "Beta"], ["Beta"], []]);
});
