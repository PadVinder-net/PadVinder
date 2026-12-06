import { expect, test } from "vitest";
import { CONFINE_MIN_SPAN_M, confineLimits, withMargin, zoomShowing } from "./confine";
import { metersPerPixelAt } from "./map-view";
import type { MapBounds } from "./map-types";

// A made-up route of about 700 by 220 meters.
const route: MapBounds = [6.88, 52.2, 6.89, 52.202];

const mercatorY = (latitude: number) =>
  Math.log(Math.tan(Math.PI / 4 + (latitude * Math.PI) / 360));

test("the margin adds a share of the width and height on each side", () => {
  const [west, south, east, north] = withMargin(route);
  expect(west).toBeCloseTo(6.8795, 6);
  expect(east).toBeCloseTo(6.8905, 6);
  expect(north - route[3]).toBeGreaterThan(0);
  expect(route[1] - south).toBeGreaterThan(0);
  const [, , east10] = withMargin(route, 0.1);
  expect(east10).toBeCloseTo(6.891, 6);
});

test("the box is widened to the map's shape around the same middle", () => {
  // A tall map: the wide route grows in height until it has the map's shape.
  const { maxBounds } = confineLimits(route, 300, 600);
  const [west, south, east, north] = maxBounds;
  expect(west).toBeCloseTo(route[0], 9);
  expect(east).toBeCloseTo(route[2], 9);
  const width = ((east - west) * Math.PI) / 180;
  const height = mercatorY(north) - mercatorY(south);
  expect(height / width).toBeCloseTo(2, 6);
  expect((north + south) / 2).toBeCloseTo((route[1] + route[3]) / 2, 6);
});

test("the closest zoom shows 10 meters across the longer side", () => {
  const { maxZoom } = confineLimits(route, 390, 300);
  expect(390 * metersPerPixelAt(52.201, maxZoom)).toBeCloseTo(CONFINE_MIN_SPAN_M, 3);
});

test("a box smaller than 10 meters grows to it, so zooming out stays possible", () => {
  const point: MapBounds = [6.88, 52.2, 6.88, 52.2];
  const { maxBounds } = confineLimits(point, 400, 400);
  const widthM =
    ((maxBounds[2] - maxBounds[0]) / 360) * 40075016.686 * Math.cos((52.2 * Math.PI) / 180);
  expect(widthM).toBeCloseTo(CONFINE_MIN_SPAN_M, 3);
});

test("zoomShowing gives the zoom at which the longer side shows the span", () => {
  const zoom = zoomShowing(100, 52.2, 390, 600);
  expect(600 * metersPerPixelAt(52.2, zoom)).toBeCloseTo(100, 3);
});
