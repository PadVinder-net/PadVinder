import { afterAll, beforeAll, expect, test } from "vitest";
import { createOrganization } from "../admin";
import { importTestDrains } from "../drains-testing";
import { createTestDatabase, type TestDatabase } from "../testing";
import { cellOf } from "./cells";
import { listStreetSegmentsNear } from "./near";
import { storeStreetNetwork } from "./store";

let t: TestDatabase | undefined;
let counter = 0;
const M = 1 / 111195;
const LON = 5.1741;
const LAT = 52.032;

beforeAll(async () => {
  t = await createTestDatabase();
  const node = (id: number, longitude: number, latitude: number) => ({ id, longitude, latitude });
  await storeStreetNetwork(t.db, {
    response: {
      ways: [
        {
          id: 1,
          highway: "residential",
          name: "Dichtbij",
          nodes: [node(11, LON - 0.001, LAT + 300 * M), node(12, LON + 0.001, LAT + 300 * M)],
        },
        {
          id: 2,
          highway: "footway",
          name: null,
          nodes: [node(21, LON - 0.001, LAT + 2000 * M), node(22, LON + 0.001, LAT + 2000 * M)],
        },
      ],
      addresses: [],
    },
    cells: [cellOf({ longitude: LON, latitude: LAT })],
    source: "test",
  });
});
afterAll(async () => {
  await t?.drop();
});

async function organization(
  drains: { municipalId: string; longitude: number; latitude: number }[],
) {
  counter += 1;
  const org = await createOrganization(
    t!.db,
    { name: `Dichtbij ${counter}`, adminEmail: `near-${counter}@example.test` },
    { kind: "system" },
  );
  if (drains.length > 0) {
    await importTestDrains(t!.db, {
      organizationId: org.id,
      createdBy: org.adminUserId,
      drains,
    });
  }
  return org.id;
}

test("returns the segments around the organization's drains plus 500 m, and none further away", async () => {
  const id = await organization([{ municipalId: "1", longitude: LON, latitude: LAT }]);
  const network = await listStreetSegmentsNear(t!.db, id);
  expect(network.type).toBe("FeatureCollection");
  expect(network.features.map((f) => f.properties)).toEqual([
    { highway: "residential", name: "Dichtbij" },
  ]);
  expect(network.features[0]!.geometry.type).toBe("LineString");
});

test("an organization without drains gets an empty network, even where cells are loaded", async () => {
  const id = await organization([]);
  expect(await listStreetSegmentsNear(t!.db, id)).toEqual({
    type: "FeatureCollection",
    features: [],
  });
});

test("never returns segments near another organization's drains only", async () => {
  await organization([{ municipalId: "1", longitude: LON, latitude: LAT }]);
  const far = await organization([{ municipalId: "9", longitude: LON, latitude: LAT + 0.2 }]);
  expect((await listStreetSegmentsNear(t!.db, far)).features).toEqual([]);
});
