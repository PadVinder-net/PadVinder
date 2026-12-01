// Records one Overpass response for the fixture box, for tests and the seed. The only place that
// calls Overpass for a fixture; run it by hand: `node scripts/record-overpass-fixture.ts`.
import { writeFileSync } from "node:fs";
import { STREET_FIXTURE_BOUNDS } from "../packages/db/src/street-network/fixture-area.ts";
import { overpassQuery } from "../packages/db/src/street-network/overpass-query.ts";

const ENDPOINT = "https://overpass-api.de/api/interpreter";
const USER_AGENT = "PadVinder street network fixture (https://github.com/PadVinder-net/PadVinder)";
const OUTPUT = new URL(
  "../packages/db/src/street-network/fixtures/overpass-houten.json",
  import.meta.url,
);
const KEPT_TAGS = [
  "highway",
  "name",
  "foot",
  "access",
  "motorroad",
  "addr:street",
  "addr:housenumber",
];
const MAX_BYTES = 1_000_000;

const response = await fetch(ENDPOINT, {
  method: "POST",
  headers: { "User-Agent": USER_AGENT, "Content-Type": "application/x-www-form-urlencoded" },
  body: new URLSearchParams({ data: overpassQuery(STREET_FIXTURE_BOUNDS) }),
});
if (!response.ok) throw new Error(`Overpass answered ${response.status}`);
const body = (await response.json()) as { remark?: string; elements: Record<string, unknown>[] };
if (body.remark) throw new Error(`Overpass remark: ${body.remark}`);

const elements = body.elements.map((element) => {
  const kept: Record<string, unknown> = {};
  for (const key of ["type", "id", "lat", "lon", "nodes", "center"]) {
    if (element[key] !== undefined) kept[key] = element[key];
  }
  const tags = (element.tags ?? {}) as Record<string, string>;
  const keptTags = Object.fromEntries(
    KEPT_TAGS.filter((tag) => tag in tags).map((t) => [t, tags[t]]),
  );
  if (Object.keys(keptTags).length > 0) kept.tags = keptTags;
  return kept;
});

const json = JSON.stringify({
  fetchedOn: new Date().toISOString().slice(0, 10),
  bounds: STREET_FIXTURE_BOUNDS,
  elements,
});
if (json.length > MAX_BYTES) throw new Error(`Fixture is ${json.length} bytes, above 1 MB`);
writeFileSync(OUTPUT, json + "\n");
console.log(`Wrote ${elements.length} elements, ${json.length} bytes`);
