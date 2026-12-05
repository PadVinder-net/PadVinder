import { readFileSync } from "node:fs";
import { afterAll, beforeAll, expect, test } from "vitest";
import { createOrganization } from "./admin";
import { listDrains } from "./drains";
import { seedDrains } from "./seed-drains";
import { readSeedTransectFile } from "./seed-transects";
import { cutWays } from "./street-network/cut-ways";
import { parseOverpassResponse } from "./street-network/overpass";
import { createTestDatabase, type TestDatabase } from "./testing";
import { drainsAlongLine } from "./transect-route";

const segments = () =>
  cutWays(
    parseOverpassResponse(
      JSON.parse(
        readFileSync(
          new URL("./street-network/fixtures/overpass-houten.json", import.meta.url),
          "utf8",
        ),
      ),
    ).ways,
    new Set(),
  );

let t: TestDatabase | undefined;
beforeAll(async () => {
  t = await createTestDatabase();
});
afterAll(async () => {
  await t?.drop();
});

test("the seed file has the two drain routes of Voorbeeldstad", () => {
  expect(
    readSeedTransectFile().features.map((f) => [f.properties.name, f.properties.workingGroup]),
  ).toEqual([
    ["Rondje Noord", "Noord"],
    ["Stationsroute", "Zuid"],
  ]);
});

test("each seed line is built on the fixture's coordinates and passes at least four seed drains", async () => {
  // Every edge of a line is an edge of one cut segment, in either direction, so the street runs
  // match; the waypoints are positions of the line, starting and ending with its ends.
  const edges = new Set<string>();
  for (const segment of segments()) {
    segment.coordinates.slice(1).forEach((to, i) => {
      const from = segment.coordinates[i]!;
      edges.add(JSON.stringify([from, to]));
      edges.add(JSON.stringify([to, from]));
    });
  }
  const { id: organizationId, adminUserId } = await createOrganization(
    t!.db,
    { name: "Seed Trajecten", adminEmail: "seed-trajecten@example.test" },
    { kind: "system" },
  );
  await seedDrains(t!.db, { organizationId, createdBy: adminUserId });
  const { drains } = await listDrains(t!.db, {
    organizationId,
    filter: "all",
    pageSize: 50,
    now: new Date(),
  });
  const municipalId = new Map(drains.map((d) => [d.id, d.municipalId]));

  const onALine = new Set<string>();
  for (const feature of readSeedTransectFile().features) {
    const { coordinates } = feature.geometry;
    coordinates.slice(1).forEach((to, i) => {
      expect(edges.has(JSON.stringify([coordinates[i], to]))).toBe(true);
    });
    const waypoints = feature.properties.waypoints.map((p) => JSON.stringify(p));
    expect(waypoints[0]).toBe(JSON.stringify(coordinates[0]));
    expect(waypoints.at(-1)).toBe(JSON.stringify(coordinates.at(-1)));
    const positions = new Set(coordinates.map((p) => JSON.stringify(p)));
    expect(waypoints.every((p) => positions.has(p))).toBe(true);

    const along = await drainsAlongLine(t!.db, {
      organizationId,
      line: feature.geometry,
      exceptIds: [],
    });
    expect(along.length).toBeGreaterThanOrEqual(4);
    for (const id of along) onALine.add(municipalId.get(id)!);
  }
  expect(onALine.has("VBS-024")).toBe(false);
  expect(drains.length - onALine.size).toBeGreaterThanOrEqual(4);
});
