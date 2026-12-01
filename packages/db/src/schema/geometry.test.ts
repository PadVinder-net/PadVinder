import { afterAll, beforeAll, expect, test } from "vitest";
import { createTestDatabase, type TestDatabase } from "../testing";
import { parseEwkbLineString, parseEwkbMultiPoint } from "./geometry";
import { organizations, workingGroups } from "./organizations";
import { streetSegments } from "./street-network";
import { transects } from "./transects";

let t: TestDatabase | undefined;
beforeAll(async () => {
  t = await createTestDatabase();
});
afterAll(async () => {
  await t?.drop();
});

test("a line goes in as GeoJSON and comes back as the same GeoJSON", async () => {
  const line = {
    type: "LineString",
    coordinates: [
      [5.17, 52.03],
      [5.171, 52.0305],
    ],
  } as const;
  await t!.db.insert(streetSegments).values({
    osmWayId: 1,
    segmentIndex: 0,
    nodeIds: [1, 2],
    geom: { ...line, coordinates: line.coordinates.map((c) => [...c]) },
    highway: "residential",
    name: null,
    cellX: 517,
    cellY: 5203,
  });
  const [row] = await t!.db.select({ geom: streetSegments.geom }).from(streetSegments);
  expect(row!.geom).toEqual(line);
});

test("parseEwkbLineString reads both byte orders, with and without an SRID", () => {
  // Little endian, SRID flag, 4326, two points (1,2) and (3,4).
  const le = Buffer.alloc(1 + 4 + 4 + 4 + 32);
  le.writeUInt8(1, 0);
  le.writeUInt32LE(0x20000002, 1);
  le.writeUInt32LE(4326, 5);
  le.writeUInt32LE(2, 9);
  [1, 2, 3, 4].forEach((v, i) => le.writeDoubleLE(v, 13 + i * 8));
  expect(parseEwkbLineString(le.toString("hex"))).toEqual({
    type: "LineString",
    coordinates: [
      [1, 2],
      [3, 4],
    ],
  });
  // Big endian, no SRID.
  const be = Buffer.alloc(1 + 4 + 4 + 32);
  be.writeUInt8(0, 0);
  be.writeUInt32BE(2, 1);
  be.writeUInt32BE(2, 5);
  [1, 2, 3, 4].forEach((v, i) => be.writeDoubleBE(v, 9 + i * 8));
  expect(parseEwkbLineString(be.toString("hex")).coordinates).toEqual([
    [1, 2],
    [3, 4],
  ]);
});

test("parseEwkbLineString refuses a point", async () => {
  const { rows } = await t!.pool.query(
    "select ST_AsEWKB(ST_SetSRID(ST_MakePoint(1, 2), 4326))::text as hex",
  );
  const hex = Buffer.from(String(rows[0].hex).replace(/^\\x/, ""), "hex").toString("hex");
  expect(() => parseEwkbLineString(hex)).toThrow("Expected a LineString (type 2), got WKB type 1");
});

test("waypoints go in as a GeoJSON MultiPoint and come back the same", async () => {
  const [org] = await t!.db.insert(organizations).values({ name: "Org waypoints" }).returning();
  const [group] = await t!.db
    .insert(workingGroups)
    .values({ organizationId: org!.id, name: "Noord", city: "Voorbeeldstad" })
    .returning();
  const waypoints = {
    type: "MultiPoint",
    coordinates: [
      [5.17, 52.03],
      [5.171, 52.0305],
      [5.172, 52.031],
    ],
  } as const;
  await t!.db.insert(transects).values({
    organizationId: org!.id,
    workingGroupId: group!.id,
    kind: "drain",
    name: "Rondje",
    line: {
      type: "LineString",
      coordinates: [
        [5.17, 52.03],
        [5.172, 52.031],
      ],
    },
    waypoints: { type: "MultiPoint", coordinates: waypoints.coordinates.map((c) => [...c]) },
    lengthM: 120,
    color: "#c8102e",
  });
  const [row] = await t!.db.select({ waypoints: transects.waypoints }).from(transects);
  expect(row!.waypoints).toEqual(waypoints);
});

test("parseEwkbMultiPoint refuses a LineString", async () => {
  const { rows } = await t!.pool.query(
    "select ST_AsEWKB(ST_SetSRID(ST_MakeLine(ST_MakePoint(1, 2), ST_MakePoint(3, 4)), 4326))::text as hex",
  );
  const hex = Buffer.from(String(rows[0].hex).replace(/^\\x/, ""), "hex").toString("hex");
  expect(() => parseEwkbMultiPoint(hex)).toThrow("Expected a MultiPoint (type 4), got WKB type 2");
});
