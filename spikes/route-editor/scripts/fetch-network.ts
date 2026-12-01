// Fetches the streets and paths of the XL box from Overpass once, then cuts the four sizes.
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import type { OverpassElement } from "./network.ts";
import {
  WALKABLE_HIGHWAYS,
  bboxAround,
  cutWaysAtSharedNodes,
  densify,
  uniqueCoordinateCount,
  waysWithin,
} from "./network.ts";

export const CENTER: [number, number] = [6.218, 52.1445];
export const HALF_SIZES = { S: 350, M: 1000, L: 2500, XL: 5000 } as const;
const DENSE_SPACING_METERS = 10;
const dataDir = new URL("../public/data/", import.meta.url);
const rawFile = new URL("overpass-xl.json", dataDir);

async function fetchOverpass(): Promise<string> {
  const [west, south, east, north] = bboxAround(CENTER, HALF_SIZES.XL);
  const query = `[out:json][timeout:180];way["highway"~"^(${WALKABLE_HIGHWAYS.join("|")})$"](${south},${west},${north},${east});out body;>;out skel qt;`;
  for (let attempt = 1; attempt <= 5; attempt++) {
    const response = await fetch("https://overpass-api.de/api/interpreter", {
      method: "POST",
      headers: {
        "User-Agent": "PadVinder route editor proof (https://github.com/PadVinder-net/PadVinder)",
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: new URLSearchParams({ data: query }),
    });
    if (response.ok) return await response.text();
    if (response.status !== 429 && response.status !== 504)
      throw new Error(`Overpass answered ${response.status}`);
    console.log(`Overpass answered ${response.status}, attempt ${attempt} of 5; waiting 30 s`);
    await new Promise((resolve) => setTimeout(resolve, 30_000));
  }
  throw new Error("Overpass did not answer after 5 attempts");
}

mkdirSync(dataDir, { recursive: true });
if (!existsSync(rawFile)) {
  console.log("Fetching from Overpass");
  writeFileSync(rawFile, await fetchOverpass());
} else {
  console.log("Reusing overpass-xl.json; no request made");
}
const elements = (JSON.parse(readFileSync(rawFile, "utf8")) as { elements: OverpassElement[] })
  .elements;

const sizes: Record<string, { features: number; uniqueCoordinates: number; bytes: number }> = {};
for (const [size, halfSize] of Object.entries(HALF_SIZES)) {
  const plain = cutWaysAtSharedNodes(waysWithin(elements, bboxAround(CENTER, halfSize)));
  const variants = { [`network-${size}`]: plain, [`network-${size}-dense`]: densify(plain, DENSE_SPACING_METERS) };
  for (const [name, network] of Object.entries(variants)) {
    const file = new URL(`${name}.geojson`, dataDir);
    writeFileSync(file, JSON.stringify(network));
    sizes[name] = {
      features: network.features.length,
      uniqueCoordinates: uniqueCoordinateCount(network),
      bytes: statSync(file).size,
    };
  }
}
writeFileSync(new URL("sizes.json", dataDir), JSON.stringify(sizes, null, 2));
console.table(sizes);
