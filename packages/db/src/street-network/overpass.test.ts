import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import { STREET_FIXTURE_BOUNDS } from "./fixture-area";
import { isWalkable, OverpassResponseError, parseOverpassResponse } from "./overpass";
import { overpassQuery, WALKABLE_HIGHWAYS } from "./overpass-query";

const readFixture = (): unknown =>
  JSON.parse(readFileSync(new URL("./fixtures/overpass-houten.json", import.meta.url), "utf8"));

test("keeps exactly the walkable ways", () => {
  expect(isWalkable({ highway: "residential" })).toBe(true);
  for (const tags of [
    { highway: "motorway" },
    { highway: "trunk_link" },
    { highway: "residential", motorroad: "yes" },
    { highway: "footway", foot: "no" },
    { highway: "service", access: "private" },
    { highway: "track", access: "no" },
  ] as Record<string, string>[]) {
    expect(isWalkable(tags)).toBe(false);
  }
  expect(isWalkable({ highway: "service", access: "private", foot: "yes" })).toBe(true);
});

test("reads streets and addresses from the recorded response", () => {
  const { ways, addresses } = parseOverpassResponse(readFixture());
  expect(ways.length).toBeGreaterThan(20);
  expect(ways.every((way) => WALKABLE_HIGHWAYS.includes(way.highway))).toBe(true);
  expect(ways.some((way) => way.name !== null)).toBe(true);
  expect(addresses.some((address) => address.osmType === "way")).toBe(true);
});

test("a runtime-error remark is an error, not an empty network", () => {
  expect(() =>
    parseOverpassResponse({ elements: [], remark: "runtime error: Query timed out" }),
  ).toThrow(OverpassResponseError);
  expect(() => parseOverpassResponse({ remark: "runtime remark: out of memory" })).toThrow(
    OverpassResponseError,
  );
  expect(() => parseOverpassResponse({ version: 0.6 })).toThrow(OverpassResponseError);
});

test("a way with a missing node is dropped", () => {
  const { ways } = parseOverpassResponse({
    elements: [
      { type: "node", id: 1, lat: 52, lon: 5 },
      { type: "way", id: 9, nodes: [1, 2], tags: { highway: "footway" } },
    ],
  });
  expect(ways).toEqual([]);
});

test("the query asks for the box in Overpass order and only the walkable types", () => {
  const query = overpassQuery(STREET_FIXTURE_BOUNDS);
  expect(query).toContain("(52.0300000,5.1710000,52.0350000,5.1790000)");
  expect(query).toContain(`^(${WALKABLE_HIGHWAYS.join("|")})$`);
  expect(query).not.toContain("motorway");
  expect(query.startsWith("[out:json][timeout:90];")).toBe(true);
});
