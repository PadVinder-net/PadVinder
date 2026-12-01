import { expect, test } from "vitest";
import {
  MAP_FIXTURE_BOUNDS,
  MAP_FIXTURE_CENTER,
  MAP_FIXTURE_TILE,
  defaultMapStyleUrl,
} from "./base-map";

test("without the define, the default style is OpenFreeMap", () => {
  expect(defaultMapStyleUrl()).toBe("https://tiles.openfreemap.org/styles/liberty");
});

test("the fixture bounds lie inside the fixture tile and contain the center", () => {
  const { z, x, y } = MAP_FIXTURE_TILE;
  const n = 2 ** z;
  const lon = (tx: number) => (tx / n) * 360 - 180;
  const lat = (ty: number) => (Math.atan(Math.sinh(Math.PI * (1 - (2 * ty) / n))) * 180) / Math.PI;
  const [west, south, east, north] = MAP_FIXTURE_BOUNDS;
  expect(west).toBeGreaterThan(lon(x));
  expect(east).toBeLessThan(lon(x + 1));
  expect(north).toBeLessThan(lat(y));
  expect(south).toBeGreaterThan(lat(y + 1));
  expect(MAP_FIXTURE_CENTER.longitude).toBeGreaterThan(west);
  expect(MAP_FIXTURE_CENTER.longitude).toBeLessThan(east);
  expect(MAP_FIXTURE_CENTER.latitude).toBeGreaterThan(south);
  expect(MAP_FIXTURE_CENTER.latitude).toBeLessThan(north);
});
