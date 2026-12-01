// No imports: scripts/record-overpass-fixture.ts runs this file with Node's type stripping.

/** The `highway` values of walkable ways (the spec's list; motorways and trunks are not in it). */
export const WALKABLE_HIGHWAYS = [
  "footway",
  "path",
  "pedestrian",
  "living_street",
  "residential",
  "service",
  "unclassified",
  "tertiary",
  "secondary",
  "primary",
  "cycleway",
  "steps",
  "track",
];

/** The Overpass query for one box `[west, south, east, north]`; Overpass wants south first. */
export function overpassQuery(bounds: [number, number, number, number]): string {
  const [west, south, east, north] = bounds;
  const box = [south, west, north, east].map((value) => value.toFixed(7)).join(",");
  return [
    "[out:json][timeout:90];",
    `way["highway"~"^(${WALKABLE_HIGHWAYS.join("|")})$"](${box})->.ways;`,
    ".ways out body;",
    ".ways >;",
    "out skel qt;",
    `nwr["addr:housenumber"]["addr:street"](${box});`,
    "out center tags qt;",
  ].join("\n");
}
