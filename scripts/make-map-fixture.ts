// Makes packages/ui/map-fixture/: one OpenStreetMap vector tile with its style, glyphs and
// sprites, so Storybook and the tests never call OpenFreeMap.
//
//   node scripts/make-map-fixture.ts
import { mkdirSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import {
  MAP_FIXTURE_BOUNDS,
  MAP_FIXTURE_TILE,
  OPENFREEMAP_STYLE_URL,
} from "../packages/ui/src/components/map/base-map.ts";

/** Latin, Latin Extended-A, and general punctuation such as the right quote and the en dash. */
export const GLYPH_RANGES = ["0-255", "256-511", "8192-8447"];
export const USER_AGENT = "PadVinder map fixture (https://github.com/PadVinder-net/PadVinder)";

// The root has no maplibre-gl, so this is the part of the style type the script uses.
interface StyleLayer {
  id: string;
  type: string;
  source?: string;
  layout?: Record<string, unknown>;
  [key: string]: unknown;
}
export interface StyleLike {
  version: number;
  sprite?: unknown;
  glyphs?: string;
  sources: Record<string, unknown>;
  layers: StyleLayer[];
  [key: string]: unknown;
}
interface TileJsonLike {
  attribution?: string;
  tiles: string[];
}

export function fontStacks(style: StyleLike): string[] {
  const stacks = new Set<string>();
  for (const layer of style.layers) {
    const font = layer.layout?.["text-font"];
    if (font === undefined) continue;
    if (!Array.isArray(font) || !font.every((name) => typeof name === "string")) {
      throw new Error(`Layer ${layer.id}: text-font is not an array of strings`);
    }
    stacks.add(font.join(","));
  }
  return [...stacks].sort();
}

export function fixtureStyle(
  style: StyleLike,
  tileJson: TileJsonLike,
  { bounds }: { bounds: number[] },
): StyleLike {
  if (typeof style.sprite !== "string") throw new Error("The style's sprite is not a single URL");
  const layers = style.layers.filter(
    (layer) => layer.source === undefined || layer.source === "openmaptiles",
  );
  if (layers.some((layer) => layer.source !== undefined) && !("openmaptiles" in style.sources)) {
    throw new Error("A kept layer uses source openmaptiles, which the style lacks");
  }
  return {
    ...style,
    sprite: `sprites/${style.sprite.split("/").pop()}`,
    glyphs: "fonts/{fontstack}/{range}.pbf",
    sources: {
      openmaptiles: {
        type: "vector",
        tiles: ["tiles/{z}/{x}/{y}.pbf"],
        minzoom: 14,
        maxzoom: 14,
        bounds,
        attribution: tileJson.attribution,
      },
    },
    layers,
  };
}

export function tileUrl(template: string, { z, x, y }: { z: number; x: number; y: number }) {
  return template.replace("{z}", String(z)).replace("{x}", String(x)).replace("{y}", String(y));
}

async function fetchBytes(url: string): Promise<Buffer> {
  const response = await fetch(url, { headers: { "User-Agent": USER_AGENT } });
  if (response.status !== 200) throw new Error(`${url} answered ${response.status}`);
  return Buffer.from(await response.arrayBuffer());
}

async function fetchJson<T>(url: string): Promise<T> {
  return JSON.parse((await fetchBytes(url)).toString("utf8")) as T;
}

function sizeOfDirectory(directory: string): number {
  let total = 0;
  for (const entry of readdirSync(directory, { withFileTypes: true, recursive: true })) {
    if (entry.isFile()) total += statSync(join(entry.parentPath, entry.name)).size;
  }
  return total;
}

async function main(): Promise<void> {
  const directory = join(import.meta.dirname, "..", "packages", "ui", "map-fixture");
  const style = await fetchJson<StyleLike>(OPENFREEMAP_STYLE_URL);
  const openmaptiles = style.sources.openmaptiles as { url?: string } | undefined;
  if (!openmaptiles?.url) throw new Error("The style's openmaptiles source has no url");
  const tileJson = await fetchJson<TileJsonLike>(openmaptiles.url);
  const template = tileJson.tiles[0];
  if (template === undefined) throw new Error("The TileJSON has no tiles");
  const result = fixtureStyle(style, tileJson, { bounds: MAP_FIXTURE_BOUNDS });

  const files = new Map<string, Buffer>();
  files.set(
    `tiles/${MAP_FIXTURE_TILE.z}/${MAP_FIXTURE_TILE.x}/${MAP_FIXTURE_TILE.y}.pbf`,
    await fetchBytes(tileUrl(template, MAP_FIXTURE_TILE)),
  );
  const glyphs = style.glyphs as string;
  for (const stack of fontStacks(style)) {
    for (const range of GLYPH_RANGES) {
      const url = glyphs
        .replace("{fontstack}", encodeURIComponent(stack))
        .replace("{range}", encodeURIComponent(range));
      files.set(`fonts/${stack}/${range}.pbf`, await fetchBytes(url));
    }
  }
  const sprite = style.sprite as string;
  const spriteName = sprite.split("/").pop();
  for (const suffix of [".json", ".png", "@2x.json", "@2x.png"]) {
    files.set(`sprites/${spriteName}${suffix}`, await fetchBytes(sprite + suffix));
  }

  for (const entry of readdirSync(directory)) {
    if (entry !== "README.md") rmSync(join(directory, entry), { recursive: true, force: true });
  }
  for (const [path, bytes] of files) {
    mkdirSync(dirname(join(directory, path)), { recursive: true });
    writeFileSync(join(directory, path), bytes);
  }
  writeFileSync(join(directory, "style.json"), JSON.stringify(result, null, 2) + "\n");
  writeFileSync(
    join(directory, "source.json"),
    JSON.stringify(
      {
        fetchedOn: new Date().toISOString().slice(0, 10),
        style: OPENFREEMAP_STYLE_URL,
        tiles: template,
        tile: MAP_FIXTURE_TILE,
        glyphRanges: GLYPH_RANGES,
      },
      null,
      2,
    ) + "\n",
  );
  console.log(`Wrote ${files.size + 2} files, ${sizeOfDirectory(directory)} bytes`);
}

if (import.meta.filename === process.argv[1]) {
  await main();
}
