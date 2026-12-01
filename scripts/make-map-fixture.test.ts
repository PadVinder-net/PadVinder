import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import {
  MAP_FIXTURE_BOUNDS,
  MAP_FIXTURE_TILE,
} from "../packages/ui/src/components/map/base-map.ts";
import { GLYPH_RANGES, fixtureStyle, fontStacks, tileUrl } from "./make-map-fixture.ts";

const fixtureDirectory = join(import.meta.dirname, "..", "packages", "ui", "map-fixture");

const style = {
  version: 8,
  sprite: "https://example.test/sprites/v1/ofm",
  glyphs: "https://example.test/fonts/{fontstack}/{range}.pbf",
  sources: {
    openmaptiles: { type: "vector", url: "https://example.test/planet" },
    ne2_shaded: { type: "raster", tiles: ["https://example.test/ne/{z}/{x}/{y}.png"] },
  },
  layers: [
    { id: "background", type: "background" },
    { id: "natural_earth", type: "raster", source: "ne2_shaded" },
    { id: "road", type: "line", source: "openmaptiles", "source-layer": "transportation" },
  ],
};
const tileJson = { attribution: "© OSM", tiles: ["https://example.test/t/{z}/{x}/{y}.pbf"] };

describe("fixtureStyle", () => {
  test("keeps only the vector layers and points everything at the fixture", () => {
    const result = fixtureStyle(style, tileJson, { bounds: [1, 2, 3, 4] });
    expect(result.layers.map((layer) => layer.id)).toEqual(["background", "road"]);
    expect(result.sources).toEqual({
      openmaptiles: {
        type: "vector",
        tiles: ["tiles/{z}/{x}/{y}.pbf"],
        minzoom: 14,
        maxzoom: 14,
        bounds: [1, 2, 3, 4],
        attribution: "© OSM",
      },
    });
    expect(result.glyphs).toBe("fonts/{fontstack}/{range}.pbf");
    expect(result.sprite).toBe("sprites/ofm");
  });

  test("refuses an array sprite", () => {
    const withArray = { ...style, sprite: [{ id: "a", url: "https://example.test/a" }] };
    expect(() => fixtureStyle(withArray, tileJson, { bounds: [1, 2, 3, 4] })).toThrow(/sprite/);
  });

  test("refuses a kept layer whose source is missing", () => {
    const broken = {
      ...style,
      layers: [{ id: "x", type: "line", source: "openmaptiles" }],
      sources: {},
    };
    expect(() => fixtureStyle(broken, tileJson, { bounds: [1, 2, 3, 4] })).toThrow(/source/);
  });
});

test("tileUrl fills the template", () => {
  expect(tileUrl("https://example.test/{z}/{x}/{y}.pbf", { z: 14, x: 1, y: 2 })).toBe(
    "https://example.test/14/1/2.pbf",
  );
});

describe("fontStacks", () => {
  const layer = (font: unknown) => ({ id: "l", type: "symbol", layout: { "text-font": font } });
  test("lists each stack once, joined by commas", () => {
    const result = fontStacks({
      ...style,
      layers: [layer(["A"]), layer(["A"]), layer(["B", "C"]), { id: "n", type: "line" }],
    });
    expect(result).toEqual(["A", "B,C"]);
  });

  test("refuses a text-font expression", () => {
    expect(() => fontStacks({ ...style, layers: [layer(["literal", ["A"]])] })).toThrow(
      /text-font/,
    );
    expect(() => fontStacks({ ...style, layers: [layer("A")] })).toThrow(/text-font/);
  });
});

describe("the committed fixture", () => {
  const read = (path: string) => readFileSync(join(fixtureDirectory, path), "utf8");
  const committedStyle = () => JSON.parse(read("style.json"));

  test("has every glyph range of every font stack its style uses", () => {
    const stacks = fontStacks(committedStyle());
    expect(stacks.length).toBeGreaterThan(0);
    for (const stack of stacks) {
      for (const range of GLYPH_RANGES) {
        expect(
          existsSync(join(fixtureDirectory, "fonts", stack, `${range}.pbf`)),
          `${stack} ${range}`,
        ).toBe(true);
      }
    }
  });

  test("has the sprite at both pixel ratios and the tile", () => {
    for (const file of [
      "sprites/ofm.json",
      "sprites/ofm.png",
      "sprites/ofm@2x.json",
      "sprites/ofm@2x.png",
      `tiles/${MAP_FIXTURE_TILE.z}/${MAP_FIXTURE_TILE.x}/${MAP_FIXTURE_TILE.y}.pbf`,
    ]) {
      expect(statSync(join(fixtureDirectory, file)).size, file).toBeGreaterThan(0);
    }
    const icons = Object.keys(JSON.parse(read("sprites/ofm.json")));
    const icons2x = Object.keys(JSON.parse(read("sprites/ofm@2x.json")));
    expect(icons2x.sort()).toEqual(icons.sort());
    for (const layer of committedStyle().layers) {
      const image = layer.layout?.["icon-image"];
      if (typeof image === "string" && !image.includes("{")) expect(icons).toContain(image);
    }
  });

  test("names no address outside itself, except in the attribution", () => {
    const parsed = committedStyle();
    delete parsed.sources.openmaptiles.attribution;
    expect(JSON.stringify(parsed)).not.toContain("http");
  });

  test("keeps OpenStreetMap's attribution with the link to its copyright page", () => {
    expect(committedStyle().sources.openmaptiles.attribution).toContain(
      "https://www.openstreetmap.org/copyright",
    );
  });

  test("bounds its source to MAP_FIXTURE_BOUNDS", () => {
    expect(committedStyle().sources.openmaptiles.bounds).toEqual(MAP_FIXTURE_BOUNDS);
  });

  test("is smaller than 1.5 MB", () => {
    const sizeOf = (directory: string): number =>
      readdirSync(directory, { withFileTypes: true }).reduce(
        (total, entry) =>
          total +
          (entry.isDirectory()
            ? sizeOf(join(directory, entry.name))
            : statSync(join(directory, entry.name)).size),
        0,
      );
    expect(sizeOf(fixtureDirectory)).toBeLessThan(1.5 * 1024 * 1024);
  });
});
