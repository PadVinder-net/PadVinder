import { readFileSync } from "node:fs";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, expect, test } from "vitest";
import { createTestDatabase, type TestDatabase } from "../testing";
import { streetAddresses, streetNetworkCells, streetSegments } from "../schema";
import { missingStreetCells } from "./cells";
import type { OsmWay } from "./overpass";
import { parseOverpassResponse } from "./overpass";
import { storeStreetNetwork } from "./store";

let t: TestDatabase | undefined;
beforeAll(async () => {
  t = await createTestDatabase();
});
afterAll(async () => {
  await t?.drop();
});

const fixture = () =>
  parseOverpassResponse(
    JSON.parse(readFileSync(new URL("./fixtures/overpass-houten.json", import.meta.url), "utf8")),
  );
const node = (id: number, longitude: number, latitude: number) => ({ id, longitude, latitude });
const way = (id: number, nodes: OsmWay["nodes"]): OsmWay => ({
  id,
  highway: "residential",
  name: null,
  nodes,
});

test("stores the recorded response and marks the cells", async () => {
  const cells = [{ cellX: 517, cellY: 5203 }];
  const stored = await storeStreetNetwork(t!.db, { response: fixture(), cells, source: "test" });
  expect(stored.segments).toBeGreaterThan(0);
  expect(stored.addresses).toBeGreaterThan(0);
  expect(await t!.db.select().from(streetSegments)).toHaveLength(stored.segments);
  expect(await t!.db.select().from(streetAddresses)).toHaveLength(stored.addresses);
  const marked = await t!.db.select().from(streetNetworkCells);
  expect(marked).toMatchObject([{ cellX: 517, cellY: 5203, source: "test" }]);
  expect(await missingStreetCells(t!.db, [...cells, { cellX: 1, cellY: 1 }])).toEqual([
    { cellX: 1, cellY: 1 },
  ]);
});

test("a way fetched again replaces its segments instead of doubling them", async () => {
  const before = (await t!.db.select().from(streetSegments)).length;
  const again = await storeStreetNetwork(t!.db, {
    response: fixture(),
    cells: [{ cellX: 517, cellY: 5203 }],
    source: "test",
  });
  expect(again.segments).toBe(before);
  expect(await t!.db.select().from(streetSegments)).toHaveLength(before);
  expect(await t!.db.select().from(streetAddresses)).toHaveLength(again.addresses);
});

test("a crossing way loaded later cuts a stored way at the shared node", async () => {
  const a = way(9_000_001, [
    node(9_100_001, 6, 52),
    node(9_100_002, 6.001, 52),
    node(9_100_003, 6.002, 52),
  ]);
  await storeStreetNetwork(t!.db, {
    response: { ways: [a], addresses: [] },
    cells: [],
    source: "test",
  });
  const rows = () =>
    t!.db
      .select()
      .from(streetSegments)
      .where(eq(streetSegments.osmWayId, a.id))
      .orderBy(streetSegments.segmentIndex);
  expect(await rows()).toHaveLength(1);

  const b = way(9_000_002, [
    node(9_100_004, 6.001, 51.999),
    node(9_100_002, 6.001, 52),
    node(9_100_005, 6.001, 52.001),
  ]);
  await storeStreetNetwork(t!.db, {
    response: { ways: [b], addresses: [] },
    cells: [],
    source: "test",
  });
  const cut = await rows();
  expect(cut.map((row) => row.nodeIds)).toEqual([
    [9_100_001, 9_100_002],
    [9_100_002, 9_100_003],
  ]);
});
