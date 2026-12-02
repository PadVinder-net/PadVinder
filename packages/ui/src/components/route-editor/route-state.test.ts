import {
  MAX_TRANSECT_LENGTH_M,
  MAX_TRANSECT_LINE_COORDINATES,
  MAX_TRANSECT_WAYPOINTS,
} from "@padvinder/contracts";
import type { Position } from "geojson";
import { describe, expect, test } from "vitest";
import { distanceM, lineLengthM } from "../../lib/along-line";
import {
  EMPTY_ROUTE,
  addPoint,
  fromSaved,
  fromWaypoints,
  lineOf,
  previewLeg,
  undo,
  type RouteFinder,
  type RouteState,
} from "./route-state";

// A hand-made graph: A–B–C along one street, D in a part that connects to nothing.
const A: Position = [5.0, 52.0];
const B: Position = [5.001, 52.0];
const C: Position = [5.002, 52.0];
const D: Position = [5.01, 52.01];
const nodes = [A, B, C, D];
const edges: [Position, Position][] = [
  [A, B],
  [B, C],
];

const nearA: Position = [5.00005, 52.00005];
const nearC: Position = [5.00205, 52.00005];
const same = (a: Position, b: Position) => a[0] === b[0] && a[1] === b[1];

function neighbours(p: Position): Position[] {
  return edges.flatMap(([a, b]) => (same(a, p) ? [b] : same(b, p) ? [a] : []));
}

const finder: RouteFinder = {
  snap(click, maxMeters) {
    let best: Position | null = null;
    for (const node of nodes) {
      const d = distanceM(click, node);
      if (d <= maxMeters && (!best || d < distanceM(click, best))) best = node;
    }
    return best;
  },
  route(from, to) {
    if (!nodes.some((n) => same(n, from)) || !nodes.some((n) => same(n, to))) return null;
    const previous = new Map<string, Position>();
    const key = (p: Position) => p.join(",");
    const queue: Position[] = [from];
    const seen = new Set([key(from)]);
    while (queue.length > 0) {
      const p = queue.shift()!;
      if (same(p, to)) {
        const path = [p];
        while (!same(path[0]!, from)) path.unshift(previous.get(key(path[0]!))!);
        return path;
      }
      for (const n of neighbours(p)) {
        if (seen.has(key(n))) continue;
        seen.add(key(n));
        previous.set(key(n), p);
        queue.push(n);
      }
    }
    return null;
  },
};

/** Snaps nothing and routes nothing: every leg is straight. */
const emptyFinder: RouteFinder = { snap: () => null, route: () => null };

const add = (state: RouteState, click: Position, f = finder, meters = 25) => {
  const result = addPoint(state, click, f, meters);
  expect(result.refused).toBeNull();
  return result.state;
};

test("a second point on the network routes along it", () => {
  const state = add(add(EMPTY_ROUTE, nearA), nearC);
  expect(lineOf(state)).toEqual([A, B, C]);
  expect(state.waypoints).toEqual([A, C]);
  expect(state.legs).toHaveLength(1);
});

test("a click beyond snapMeters stays where it was clicked, with a straight leg", () => {
  const far: Position = [5.002, 52.001]; // about 111 m north of C
  const state = add(add(EMPTY_ROUTE, nearA), far);
  expect(state.waypoints).toEqual([A, far]);
  expect(lineOf(state)).toEqual([A, far]);
});

test("a first click far from every street stays where it was clicked", () => {
  const far: Position = [5.0, 52.003];
  const state = add(EMPTY_ROUTE, far);
  expect(state.waypoints).toEqual([far]);
  expect(state.legs).toEqual([]);
  expect(lineOf(state)).toEqual([]);
});

test("a point in an unconnected part gets a straight leg", () => {
  const state = add(add(add(EMPTY_ROUTE, nearA), nearC), D);
  expect(state.waypoints).toEqual([A, C, D]);
  expect(lineOf(state)).toEqual([A, B, C, D]);
  expect(state.legs.at(-1)).toEqual([C, D]);
});

test("a leg starts and ends exactly at its waypoints", () => {
  const shifted: RouteFinder = {
    snap: finder.snap,
    route: (from, to) => [[from[0]! + 1e-9, from[1]!], B, [to[0]!, to[1]! + 1e-9]],
  };
  const state = add(add(EMPTY_ROUTE, A, shifted), C, shifted);
  expect(state.legs[0]).toEqual([A, B, C]);
});

test("clicking the last point again changes nothing", () => {
  const state = add(add(EMPTY_ROUTE, nearA), nearC);
  const result = addPoint(state, nearC, finder, 25);
  expect(result.state).toBe(state);
  expect(result.refused).toBeNull();
});

test("undo removes the last point and its leg; undo on one point gives the empty state", () => {
  const two = add(add(EMPTY_ROUTE, nearA), nearC);
  const three = add(two, D);
  expect(undo(three)).toEqual(two);
  const one = undo(two);
  expect(one).toEqual({ waypoints: [A], legs: [] });
  expect(undo(one)).toEqual(EMPTY_ROUTE);
  expect(undo(EMPTY_ROUTE)).toEqual(EMPTY_ROUTE);
});

test("fromSaved gives the saved line back exactly, without a finder, and undo works on it", () => {
  // A street walked to C and back to B, then on to D: B is on the line twice.
  const line: Position[] = [A, B, C, B, D];
  const waypoints: Position[] = [A, C, D];
  const state = fromSaved(waypoints, line);
  expect(state).not.toBeNull();
  expect(state!.waypoints).toEqual(waypoints);
  expect(state!.legs).toEqual([
    [A, B, C],
    [C, B, D],
  ]);
  expect(lineOf(state!)).toEqual(line);
  expect(lineOf(undo(state!))).toEqual([A, B, C]);
});

test("fromSaved splits at each waypoint's first coordinate after the previous one", () => {
  const line: Position[] = [A, B, C, B];
  expect(fromSaved([A, B, B], line)!.legs).toEqual([
    [A, B],
    [B, C, B],
  ]);
  expect(fromSaved([A, C, B], line)!.legs).toEqual([
    [A, B, C],
    [C, B],
  ]);
});

test("fromSaved is null when a waypoint is not on the line", () => {
  expect(fromSaved([A, D], [A, B, C])).toBeNull();
  expect(fromSaved([B, C], [A, B, C])).toBeNull(); // the first waypoint is not the first coordinate
  expect(fromSaved([A, B], [A, B, C])).toBeNull(); // the last waypoint is not the last coordinate
  expect(fromSaved([C, A], [A, B, C])).toBeNull(); // out of order
  expect(fromSaved([A], [A])).toBeNull();
  expect(fromSaved([], [])).toEqual(EMPTY_ROUTE);
});

test("fromWaypoints rebuilds the route by adding each waypoint", () => {
  const state = fromWaypoints([A, C, D], finder, 25);
  expect(lineOf(state)).toEqual([A, B, C, D]);
  expect(state.waypoints).toEqual([A, C, D]);
});

test("the preview is the leg a click at the pointer would add, and changes nothing", () => {
  const start = add(EMPTY_ROUTE, nearA, finder);
  expect(previewLeg(start, nearC, finder, 25)).toEqual([A, B, C]);
  expect(start.waypoints).toEqual([A]);
  // Beyond snapMeters, or into a part that connects to nothing: the straight leg a click gives.
  const far: Position = [5.002, 52.002];
  expect(previewLeg(start, far, finder, 25)).toEqual([A, far]);
  expect(previewLeg(start, D, finder, 25)).toEqual([A, D]);
});

test("there is no preview before the first point, on the last point, or past a limit", () => {
  expect(previewLeg(EMPTY_ROUTE, nearA, finder, 25)).toBeNull();
  const start = add(EMPTY_ROUTE, nearA, finder);
  expect(previewLeg(start, nearA, finder, 25)).toBeNull();
  const far: Position = [5.1, 52.0]; // about 7 km east
  expect(addPoint(start, far, finder, 25).refused).toBe("length");
  expect(previewLeg(start, far, finder, 25)).toBeNull();
});

describe("limits", () => {
  // Points 10 m apart going north, with straight legs.
  const north = (i: number): Position => [5.0, 52.0 + i * 0.00009];

  test(`refuses a waypoint past ${MAX_TRANSECT_WAYPOINTS}, unchanged`, () => {
    let state = EMPTY_ROUTE;
    for (let i = 0; i < MAX_TRANSECT_WAYPOINTS; i++) state = add(state, north(i), emptyFinder);
    expect(state.waypoints).toHaveLength(MAX_TRANSECT_WAYPOINTS);
    const result = addPoint(state, north(MAX_TRANSECT_WAYPOINTS), emptyFinder, 25);
    expect(result).toEqual({ state, refused: "waypoints" });
    expect(result.state).toBe(state);
  });

  test(`refuses a leg that makes more than ${MAX_TRANSECT_LINE_COORDINATES} line coordinates`, () => {
    const bendy = (count: number): RouteFinder => ({
      snap: () => null,
      route: (from, to) =>
        Array.from({ length: count }, (_, i) => [
          from[0]! + ((to[0]! - from[0]!) * i) / (count - 1),
          from[1]! + ((to[1]! - from[1]!) * i) / (count - 1),
        ]),
    });
    const start = add(EMPTY_ROUTE, north(0), emptyFinder);
    const exactly = addPoint(start, north(1), bendy(MAX_TRANSECT_LINE_COORDINATES), 25);
    expect(exactly.refused).toBeNull();
    expect(lineOf(exactly.state)).toHaveLength(MAX_TRANSECT_LINE_COORDINATES);
    expect(addPoint(exactly.state, north(2), bendy(2), 25)).toEqual({
      state: exactly.state,
      refused: "coordinates",
    });
    expect(addPoint(start, north(1), bendy(MAX_TRANSECT_LINE_COORDINATES + 1), 25)).toEqual({
      state: start,
      refused: "coordinates",
    });
  });

  test(`refuses a click that makes the line longer than ${MAX_TRANSECT_LENGTH_M} m`, () => {
    const start = add(EMPTY_ROUTE, A, emptyFinder);
    // 4.9 km north is fine, 5.1 km is not.
    const near: Position = [5.0, 52.0 + 4_900 / 111_250];
    const far: Position = [5.0, 52.0 + 5_100 / 111_250];
    expect(lineLengthM([A, near])).toBeLessThan(MAX_TRANSECT_LENGTH_M);
    expect(lineLengthM([A, far])).toBeGreaterThan(MAX_TRANSECT_LENGTH_M);
    const accepted = addPoint(start, near, emptyFinder, 25);
    expect(accepted.refused).toBeNull();
    expect(addPoint(start, far, emptyFinder, 25)).toEqual({ state: start, refused: "length" });
    // Coming back adds length too.
    expect(addPoint(accepted.state, [5.0, 52.0 + 4_700 / 111_250], emptyFinder, 25)).toEqual({
      state: accepted.state,
      refused: "length",
    });
  });

  test("a first point is never refused", () => {
    expect(addPoint(EMPTY_ROUTE, A, emptyFinder, 25).refused).toBeNull();
  });
});
