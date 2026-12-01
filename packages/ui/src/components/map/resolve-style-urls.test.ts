import type { StyleSpecification } from "maplibre-gl";
import { expect, test } from "vitest";
import { resolveStyleUrls } from "./resolve-style-urls";

const page = "http://localhost:6006/iframe.html?id=x";

test("resolves the fixture's relative URLs against the style's URL", () => {
  const style = resolveStyleUrls(
    {
      version: 8,
      sprite: "sprites/ofm",
      glyphs: "fonts/{fontstack}/{range}.pbf",
      sources: { openmaptiles: { type: "vector", tiles: ["tiles/{z}/{x}/{y}.pbf"] } },
      layers: [],
    },
    "/map-fixture/style.json",
    page,
  );
  expect(style.sprite).toBe("http://localhost:6006/map-fixture/sprites/ofm");
  expect(style.glyphs).toBe("http://localhost:6006/map-fixture/fonts/{fontstack}/{range}.pbf");
  expect(style.sources.openmaptiles).toMatchObject({
    tiles: ["http://localhost:6006/map-fixture/tiles/{z}/{x}/{y}.pbf"],
  });
});

test("leaves absolute URLs exactly as they are", () => {
  const input: StyleSpecification = {
    version: 8,
    sprite: "https://tiles.example.test/sprites/ofm",
    glyphs: "https://tiles.example.test/fonts/{fontstack}/{range}.pbf",
    sources: {
      a: { type: "vector", url: "https://tiles.example.test/planet" },
      b: { type: "vector", tiles: ["https://tiles.example.test/{z}/{x}/{y}.pbf"] },
    },
    layers: [],
  };
  expect(resolveStyleUrls(input, "https://tiles.example.test/styles/x", page)).toEqual(input);
});

test("does not change its input", () => {
  const input: StyleSpecification = {
    version: 8,
    sprite: "sprites/ofm",
    glyphs: "fonts/{fontstack}/{range}.pbf",
    sources: { a: { type: "vector", url: "tiles.json", tiles: ["t/{z}/{x}/{y}.pbf"] } },
    layers: [],
  };
  const copy = structuredClone(input);
  const output = resolveStyleUrls(input, "/map-fixture/style.json", page);
  expect(input).toEqual(copy);
  expect(output).not.toBe(input);
});

test("resolves each entry of an array sprite", () => {
  const style = resolveStyleUrls(
    {
      version: 8,
      sprite: [
        { id: "default", url: "sprites/a" },
        { id: "other", url: "https://tiles.example.test/b" },
      ],
      sources: {},
      layers: [],
    },
    "/map-fixture/style.json",
    page,
  );
  expect(style.sprite).toEqual([
    { id: "default", url: "http://localhost:6006/map-fixture/sprites/a" },
    { id: "other", url: "https://tiles.example.test/b" },
  ]);
});
