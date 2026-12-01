import type { Position } from "geojson";
import { expect, test } from "vitest";
import { MAP_FIXTURE_BOUNDS } from "./base-map";
import {
  mapFixtureDrains,
  mapFixtureEditorDrains,
  mapFixtureEditorTransects,
  mapFixtureImportChanges,
  mapFixtureTransects,
} from "./fixtures";
import type { MapPosition } from "./map-types";

const toPosition = (p: MapPosition): Position => [p.longitude, p.latitude];

test("every position of every fixture lies inside the fixture tile", () => {
  const positions: Position[] = [
    ...mapFixtureDrains.map((drain) => toPosition(drain.position)),
    ...mapFixtureEditorDrains.map((drain) => toPosition(drain.position)),
    ...mapFixtureTransects.flatMap((transect) => transect.line),
    ...mapFixtureEditorTransects.flatMap((transect) => transect.line),
    ...mapFixtureImportChanges.flatMap((change) => [
      toPosition(change.position),
      ...(change.previousPosition ? [toPosition(change.previousPosition)] : []),
    ]),
  ];
  const [west, south, east, north] = MAP_FIXTURE_BOUNDS;
  expect(positions.length).toBeGreaterThan(30);
  for (const [longitude = NaN, latitude = NaN] of positions) {
    expect(longitude).toBeGreaterThan(west);
    expect(longitude).toBeLessThan(east);
    expect(latitude).toBeGreaterThan(south);
    expect(latitude).toBeLessThan(north);
  }
});

/** How far along the line, in degrees scaled to meters at this latitude, the point projects. */
function distanceAlong(line: Position[], point: MapPosition): number {
  const scale = Math.cos((point.latitude * Math.PI) / 180);
  const xy = ([longitude = 0, latitude = 0]: Position) => [longitude * scale, latitude] as const;
  const [px, py] = xy(toPosition(point));
  let best = { distance: Infinity, along: 0 };
  let travelled = 0;
  for (let i = 1; i < line.length; i++) {
    const [ax, ay] = xy(line[i - 1]!);
    const [bx, by] = xy(line[i]!);
    const length = Math.hypot(bx - ax, by - ay);
    const t = Math.min(
      1,
      Math.max(0, ((px - ax) * (bx - ax) + (py - ay) * (by - ay)) / length ** 2),
    );
    const distance = Math.hypot(ax + t * (bx - ax) - px, ay + t * (by - ay) - py);
    if (distance < best.distance) best = { distance, along: travelled + t * length };
    travelled += length;
  }
  return best.along;
}

test("the editor's numbered drains are 1..n in order along the line", () => {
  const numbered = mapFixtureEditorDrains.filter((drain) => drain.variant === "numbered");
  expect(numbered.map((drain) => drain.number)).toEqual(numbered.map((_, index) => index + 1));
  const line = mapFixtureEditorTransects.find((transect) => transect.id === "transect-noord")!.line;
  const along = numbered.map((drain) => distanceAlong(line, drain.position));
  expect(along).toEqual([...along].sort((a, b) => a - b));
  expect(new Set(along).size).toBe(along.length);
});

test("fixture IDs are unique per kind", () => {
  for (const ids of [
    mapFixtureDrains.map((drain) => drain.id),
    mapFixtureEditorDrains.map((drain) => drain.id),
    mapFixtureTransects.map((transect) => transect.id),
    mapFixtureImportChanges.map((change) => change.id),
  ]) {
    expect(new Set(ids).size).toBe(ids.length);
  }
});

test("the fixtures have the mix the stories show", () => {
  const plain = mapFixtureDrains.filter((drain) => drain.variant === "plain");
  expect(plain).toHaveLength(11);
  expect(plain.filter((drain) => drain.color === null)).toHaveLength(3);
  expect(plain.filter((drain) => drain.color === null && drain.farFromStreet)).toHaveLength(1);
  expect(plain.filter((drain) => drain.color !== null && drain.farFromStreet)).toHaveLength(1);
  const variants = mapFixtureEditorDrains.map((drain) => drain.variant);
  expect(variants.filter((variant) => variant === "along")).toHaveLength(2);
  const counts = Object.fromEntries(
    ["new", "changed", "unchanged", "missing"].map((kind) => [
      kind,
      mapFixtureImportChanges.filter((change) => change.change === kind).length,
    ]),
  );
  expect(counts).toEqual({ new: 3, changed: 2, unchanged: 3, missing: 2 });
});
