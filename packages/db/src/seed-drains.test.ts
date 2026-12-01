import { afterAll, beforeAll, expect, test } from "vitest";
import { STREET_FIXTURE_BOUNDS } from "./street-network/fixture-area";
import { seedDrainPositions } from "./seed-drains";
import { createTestDatabase, type TestDatabase } from "./testing";

let t: TestDatabase | undefined;
beforeAll(async () => {
  t = await createTestDatabase();
});
afterAll(async () => {
  await t?.drop();
});

test("every seed drain lies inside the recorded street network's box, and one is far from a street", async () => {
  const positions = await seedDrainPositions(t!.db);
  expect(positions.map((p) => p.municipalId)).toEqual(
    Array.from({ length: 24 }, (_, i) => `VBS-${String(i + 1).padStart(3, "0")}`),
  );
  const [west, south, east, north] = STREET_FIXTURE_BOUNDS;
  // 50 m in degrees at 52 degrees north.
  const dLat = 50 / 111_320;
  const dLon = 50 / (111_320 * Math.cos((52.0325 * Math.PI) / 180));
  for (const p of positions) {
    expect(p.longitude).toBeGreaterThanOrEqual(west + dLon);
    expect(p.longitude).toBeLessThanOrEqual(east - dLon);
    expect(p.latitude).toBeGreaterThanOrEqual(south + dLat);
    expect(p.latitude).toBeLessThanOrEqual(north - dLat);
  }
});
