import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { sql } from "drizzle-orm";
import type { LineString } from "@padvinder/contracts";
import { afterAll, beforeAll, expect, test } from "vitest";
import { createOrganization } from "./admin";
import type { DbTransaction } from "./client";
import { importTestDrains } from "./drains-testing";
import { cellOf } from "./street-network/cells";
import { storeStreetNetwork } from "./street-network/store";
import { createTestDatabase, type TestDatabase } from "./testing";
import {
  checkRouteDrains,
  computeStreetRuns,
  drainsAlongLine,
  lineCheck,
  orderDrainsAlongLine,
} from "./transect-route";
import { buildTestLine } from "./transects-testing";

let t: TestDatabase | undefined;
let counter = 0;

// One degree of latitude is about 111195 m on the sphere; enough to place drains in meters.
const M = 1 / 111195;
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
          nodes: [
            node(11, 5.172, STREET_LAT),
            node(12, 5.174, STREET_LAT),
            node(13, 5.176, STREET_LAT),
          ],
        },
        {
          id: 2,
          highway: "footway",
          name: null,
          nodes: [node(12, 5.174, STREET_LAT), node(21, 5.174, STREET_LAT + 0.0005)],
        },
        {
          id: 3,
          highway: "residential",
          name: "Lindelaan",
          nodes: [node(13, 5.176, STREET_LAT), node(31, 5.176, STREET_LAT - 0.001)],
        },
      ],
      addresses: [],
    },
    cells: [cellOf({ longitude: 5.174, latitude: STREET_LAT })],
    source: "test",
  });
});
// A second crossing, stored with the side street first, so a tie at the junction goes to it unless
// the match prefers the segment that lies along the edge.
const CROSS_LAT = 52.06;
beforeAll(async () => {
  const node = (id: number, longitude: number, latitude: number) => ({ id, longitude, latitude });
  await storeStreetNetwork(t!.db, {
    response: {
      ways: [
        {
          id: 101,
          highway: "footway",
          name: null,
          nodes: [node(112, 5.174, CROSS_LAT), node(121, 5.174, CROSS_LAT + 0.0005)],
        },
        {
          id: 102,
          highway: "residential",
          name: "Berkenlaan",
          nodes: [
            node(111, 5.172, CROSS_LAT),
            node(112, 5.174, CROSS_LAT),
            node(113, 5.176, CROSS_LAT),
          ],
        },
      ],
      addresses: [],
    },
    cells: [cellOf({ longitude: 5.174, latitude: CROSS_LAT })],
    source: "test",
  });
});
afterAll(async () => {
  await t?.drop();
});

async function newOrganization() {
  counter += 1;
  const org = await createOrganization(
    t!.db,
    { name: `Route ${counter}`, adminEmail: `route-${counter}@example.test` },
    { kind: "system" },
  );
  return { organizationId: org.id, createdBy: org.adminUserId };
}

async function storeDrains(
  org: Awaited<ReturnType<typeof newOrganization>>,
  spots: { municipalId: string; longitude: number; latitude: number }[],
): Promise<Record<string, string>> {
  const { drainIds } = await importTestDrains(t!.db, { ...org, drains: spots });
  const rows = await t!.db.execute<{ id: string; municipal_id: string }>(
    sql`select id, municipal_id from drains where organization_id = ${org.organizationId}`,
  );
  expect(drainIds).toHaveLength(spots.length);
  return Object.fromEntries(rows.rows.map((r) => [r.municipal_id, r.id]));
}

const inTx = <T>(work: (tx: DbTransaction) => Promise<T>) => t!.db.transaction(work);

// A made-up street 500 m north of the stored network, walked west to east.
const LAT = 52.0365;
const westEast = buildTestLine([
  { longitude: 5.172, latitude: LAT },
  { longitude: 5.176, latitude: LAT },
]);

test("a drain 8 m from the line is along it; one 20 m away is not; one of another organization is unknown", async () => {
  const org = await newOrganization();
  const other = await newOrganization();
  const ids = await storeDrains(org, [
    { municipalId: "near", longitude: 5.173, latitude: LAT + 8 * M },
    { municipalId: "far", longitude: 5.174, latitude: LAT - 20 * M },
  ]);
  const foreign = await storeDrains(other, [
    { municipalId: "foreign", longitude: 5.1735, latitude: LAT },
  ]);
  const result = await inTx((tx) =>
    checkRouteDrains(tx, {
      organizationId: org.organizationId,
      line: westEast,
      drainIds: [ids.near!, ids.far!, foreign.foreign!, randomUUID()],
    }),
  );
  expect(result).toEqual({ unknown: [2, 3], notAlong: [1] });
});

test("the walking order follows the line, whichever order the IDs come in", async () => {
  const org = await newOrganization();
  const ids = await storeDrains(org, [
    { municipalId: "a", longitude: 5.1725, latitude: LAT + 3 * M },
    { municipalId: "b", longitude: 5.1735, latitude: LAT - 3 * M },
    { municipalId: "c", longitude: 5.1745, latitude: LAT + 5 * M },
    { municipalId: "d", longitude: 5.1755, latitude: LAT },
  ]);
  const walked = [ids.a!, ids.b!, ids.c!, ids.d!];
  for (const shuffled of [[...walked].reverse(), [ids.c!, ids.a!, ids.d!, ids.b!]]) {
    expect(
      await inTx((tx) => orderDrainsAlongLine(tx, { line: westEast, drainIds: shuffled })),
    ).toEqual(walked);
  }
});

test("a drain on a street walked twice gets one position, stable", async () => {
  const org = await newOrganization();
  // Two drains on either side of the doubled street, at the same place along it, so they tie.
  const ids = await storeDrains(org, [
    { municipalId: "north", longitude: 5.1735, latitude: LAT + 4 * M },
    { municipalId: "south", longitude: 5.1735, latitude: LAT - 4 * M },
    { municipalId: "end", longitude: 5.1749, latitude: LAT + 2 * M },
    { municipalId: "back", longitude: 5.1745, latitude: LAT + 0.001 },
  ]);
  // There and back along the street, then north.
  const line: LineString = {
    type: "LineString",
    coordinates: [
      [5.172, LAT],
      [5.175, LAT],
      [5.1745, LAT],
      [5.1745, LAT + 0.0012],
    ],
  };
  const tied = [ids.north!, ids.south!].sort();
  const expected = [...tied, ids.end!, ids.back!];
  for (const input of [
    [ids.back!, ids.south!, ids.end!, ids.north!],
    [ids.north!, ids.end!, ids.back!, ids.south!],
  ]) {
    expect(await inTx((tx) => orderDrainsAlongLine(tx, { line, drainIds: input }))).toEqual(
      expected,
    );
    expect(
      await inTx((tx) =>
        drainsAlongLine(tx, { organizationId: org.organizationId, line, exceptIds: [] }),
      ),
    ).toEqual(expected);
  }
});

test("drainsAlongLine finds the drains along the line that are not on it yet, in walking order", async () => {
  const org = await newOrganization();
  const other = await newOrganization();
  const ids = await storeDrains(org, [
    { municipalId: "east", longitude: 5.1755, latitude: LAT - 10 * M },
    { municipalId: "west", longitude: 5.1725, latitude: LAT + 14 * M },
    { municipalId: "middle", longitude: 5.174, latitude: LAT },
    { municipalId: "outside", longitude: 5.174, latitude: LAT + 16 * M },
    { municipalId: "beyond-the-end", longitude: 5.1768, latitude: LAT },
  ]);
  await storeDrains(other, [{ municipalId: "foreign", longitude: 5.173, latitude: LAT }]);
  const line: LineString = {
    type: "LineString",
    coordinates: [
      [5.172, LAT],
      [5.176, LAT],
    ],
  };
  const along = await inTx((tx) =>
    drainsAlongLine(tx, { organizationId: org.organizationId, line, exceptIds: [ids.middle!] }),
  );
  expect(along).toEqual([ids.west!, ids.east!]);
});

test("the length is meters on the spheroid", async () => {
  const latitude = 52;
  // The radius of the parallel on WGS84: a cos φ / sqrt(1 − e² sin² φ).
  const a = 6_378_137;
  const e2 = 0.006_694_379_990_14;
  const phi = (latitude * Math.PI) / 180;
  const parallelRadius = (a * Math.cos(phi)) / Math.sqrt(1 - e2 * Math.sin(phi) ** 2);
  const deltaLongitude = ((4 / parallelRadius) * 180) / Math.PI;
  const line: LineString = {
    type: "LineString",
    coordinates: [
      [5.17, latitude],
      [5.17 + deltaLongitude, latitude],
    ],
  };
  const checked = await inTx((tx) => lineCheck(tx, line));
  expect(checked).toEqual({ lengthM: expect.closeTo(4, 2) });
  expect(Math.abs((checked as { lengthM: number }).lengthM - 4)).toBeLessThan(0.01);
});

test("an empty line and one of 60 km are refused", async () => {
  const empty: LineString = {
    type: "LineString",
    coordinates: [
      [5.17, 52],
      [5.17, 52],
    ],
  };
  const long: LineString = {
    type: "LineString",
    coordinates: [
      [5.17, 52],
      [5.17, 52.54],
    ],
  };
  expect(await inTx((tx) => lineCheck(tx, empty))).toEqual({ problem: "empty" });
  expect(await inTx((tx) => lineCheck(tx, long))).toEqual({ problem: "too_long" });
});

test("street runs follow the streets and name a straight leg null", async () => {
  const line: LineString = {
    type: "LineString",
    coordinates: [
      [5.172, STREET_LAT],
      [5.174, STREET_LAT],
      [5.176, STREET_LAT],
      [5.176, STREET_LAT - 0.001],
      [5.178, STREET_LAT - 0.002],
    ],
  };
  const runs = await inTx((tx) => computeStreetRuns(tx, line));
  expect(runs).toEqual([
    { name: "Esdoornlaan", highway: "residential", fromM: 0, toM: expect.closeTo(274.5, 0) },
    {
      name: "Lindelaan",
      highway: "residential",
      fromM: expect.closeTo(274.5, 0),
      toM: expect.any(Number),
    },
    { name: null, highway: null, fromM: expect.any(Number), toM: expect.any(Number) },
  ]);
  expect(runs[1]!.fromM).toBe(runs[0]!.toM);
  expect(runs[2]!.fromM).toBe(runs[1]!.toM);
  const checked = await inTx((tx) => lineCheck(tx, line));
  expect(runs[2]!.toM).toBeCloseTo((checked as { lengthM: number }).lengthM, 6);
});

test("a line densified between street coordinates still matches its street", async () => {
  // Esdoornlaan from 5.1720 to 5.1760, with a coordinate about every 10 m between its own nodes.
  const steps = 14;
  const coordinates: [number, number][] = [];
  for (const [from, to] of [
    [5.172, 5.174],
    [5.174, 5.176],
  ] as const) {
    for (let i = 0; i < steps; i++)
      coordinates.push([from + ((to - from) * i) / steps, STREET_LAT]);
  }
  coordinates.push([5.176, STREET_LAT]);
  const runs = await inTx((tx) => computeStreetRuns(tx, { type: "LineString", coordinates }));
  expect(runs).toEqual([
    { name: "Esdoornlaan", highway: "residential", fromM: 0, toM: expect.closeTo(274.5, 0) },
  ]);
});

test("a doubled coordinate at a junction does not split the street's run", async () => {
  const line = (coordinates: [number, number][]): LineString => ({
    type: "LineString",
    coordinates,
  });
  const plain = await inTx((tx) =>
    computeStreetRuns(
      tx,
      line([
        [5.172, CROSS_LAT],
        [5.174, CROSS_LAT],
        [5.176, CROSS_LAT],
      ]),
    ),
  );
  const doubled = await inTx((tx) =>
    computeStreetRuns(
      tx,
      line([
        [5.172, CROSS_LAT],
        [5.174, CROSS_LAT],
        [5.174, CROSS_LAT],
        [5.176, CROSS_LAT],
      ]),
    ),
  );
  expect(plain).toHaveLength(1);
  expect(doubled).toEqual(plain);
});

test("an edge whose midpoint is the junction takes the street that lies along it", async () => {
  const runs = await inTx((tx) =>
    computeStreetRuns(tx, {
      type: "LineString",
      coordinates: [
        [5.1738, CROSS_LAT],
        [5.1742, CROSS_LAT],
      ],
    }),
  );
  expect(runs).toEqual([
    { name: "Berkenlaan", highway: "residential", fromM: 0, toM: expect.any(Number) },
  ]);
});

type Cases = {
  line: [number, number][];
  drains: { id: string; longitude: number; latitude: number }[];
  expected: { along: string[]; order: string[]; distancesM: Record<string, number> };
};

function readCases(): Cases {
  const file = new URL("../../contracts/src/fixtures/along-line-cases.json", import.meta.url);
  return JSON.parse(readFileSync(file, "utf8")) as Cases;
}

test("the shared cases: PostGIS gives the expected along set, order and distances", async () => {
  const cases = readCases();
  const org = await newOrganization();
  const ids = await storeDrains(
    org,
    cases.drains.map((d) => ({ municipalId: d.id, longitude: d.longitude, latitude: d.latitude })),
  );
  const nameOf = Object.fromEntries(Object.entries(ids).map(([name, id]) => [id, name]));
  const line: LineString = { type: "LineString", coordinates: cases.line };

  const along = await inTx((tx) =>
    drainsAlongLine(tx, { organizationId: org.organizationId, line, exceptIds: [] }),
  );
  expect(along.map((id) => nameOf[id])).toEqual(
    cases.expected.order.filter((name) => cases.expected.along.includes(name)),
  );
  expect(new Set(along.map((id) => nameOf[id]))).toEqual(new Set(cases.expected.along));

  const drainIds = cases.drains.map((d) => ids[d.id]!);
  const ordered = await inTx((tx) => orderDrainsAlongLine(tx, { line, drainIds }));
  expect(ordered.map((id) => nameOf[id])).toEqual(cases.expected.order);

  const checked = await inTx((tx) =>
    checkRouteDrains(tx, { organizationId: org.organizationId, line, drainIds }),
  );
  expect(checked.unknown).toEqual([]);
  expect(checked.notAlong.map((i) => cases.drains[i]!.id).sort()).toEqual(
    cases.drains
      .map((d) => d.id)
      .filter((name) => !cases.expected.along.includes(name))
      .sort(),
  );

  const distances = await t!.db.execute<{ municipal_id: string; distance_m: number }>(sql`
    select municipal_id,
      st_distance(location::geography, st_setsrid(st_geomfromgeojson(${JSON.stringify(line)}), 4326)::geography) as distance_m
    from drains where organization_id = ${org.organizationId}
  `);
  for (const row of distances.rows) {
    const expected = cases.expected.distancesM[row.municipal_id]!;
    expect(Math.abs(Number(row.distance_m) - expected)).toBeLessThan(0.005);
    // No drain sits within a few millimeters of the 15 m edge, so the browser cannot round across it.
    expect(Math.abs(Number(row.distance_m) - 15)).toBeGreaterThan(0.05);
  }
});
