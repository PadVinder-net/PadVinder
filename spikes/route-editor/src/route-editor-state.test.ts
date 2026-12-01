import assert from "node:assert/strict";
import { test } from "node:test";
import type { Position } from "geojson";
import type { RoutingLike } from "./route-editor-state.ts";
import { addPoint, fromWaypoints, lineOf, restart, undo } from "./route-editor-state.ts";

// A hand-made network of five segments: a square A-B-C-D-A, and a loose segment E-F.
const A: Position = [6.0, 52.0];
const B: Position = [6.001, 52.0];
const C: Position = [6.001, 52.001];
const D: Position = [6.0, 52.001];
const E: Position = [6.01, 52.0];
const F: Position = [6.011, 52.0];
const square = [A, B, C, D];
const nodes = [...square, E, F];
const meters = (a: Position, b: Position) =>
  Math.hypot((a[0]! - b[0]!) * 68_400, (a[1]! - b[1]!) * 111_200);

const routing: RoutingLike = {
  getClosestNetworkCoordinates: (coordinate, _max, maxKm) => {
    const nearest = nodes.reduce((best, n) =>
      meters(n, coordinate) < meters(best, coordinate) ? n : best,
    );
    return meters(nearest, coordinate) <= maxKm * 1000 ? [nearest] : [];
  },
  getRoute: (start, end) => {
    const from = square.indexOf(start);
    const to = square.indexOf(end);
    if (from === -1 || to === -1) {
      const loose = [E, F].includes(start) && [E, F].includes(end);
      if (!loose) return null;
      return line([start, end]);
    }
    const forward: Position[] = [];
    for (let i = from; ; i = (i + 1) % 4) {
      forward.push(square[i]!);
      if (i === to) break;
    }
    const backward: Position[] = [];
    for (let i = from; ; i = (i + 3) % 4) {
      backward.push(square[i]!);
      if (i === to) break;
    }
    return line(forward.length <= backward.length ? forward : backward);
  },
};
function line(coordinates: Position[]) {
  return {
    type: "Feature" as const,
    properties: {},
    geometry: { type: "LineString" as const, coordinates },
  };
}
const draw = (...clicks: Position[]) =>
  clicks.reduce((state, click) => addPoint(state, click, routing, 20), restart());

test("a second point on the network routes along it", () => {
  const state = draw([6.00001, 52.00001], C);
  assert.deepEqual(state.waypoints, [A, C]);
  assert.equal(state.legs[0]!.straight, false);
  assert.deepEqual(lineOf(state), [A, B, C]);
});

test("a point beyond snapMeters is kept as clicked and joined with a straight leg", () => {
  const off: Position = [6.0005, 52.0005];
  const state = draw(A, off, C);
  assert.deepEqual(state.waypoints, [A, off, C]);
  assert.deepEqual(
    state.legs.map((leg) => leg.straight),
    [true, true],
  );
  assert.deepEqual(lineOf(state), [A, off, C]);
  assert.deepEqual(draw(off).waypoints, [off]);
});

test("a point in an unconnected part gets a straight leg", () => {
  const state = draw(A, E, F);
  assert.deepEqual(lineOf(state), [A, E, F]);
  assert.deepEqual(
    state.legs.map((leg) => leg.straight),
    [true, false],
  );
});

test("undo removes the last point and its leg; undo on one point gives the empty state", () => {
  const state = undo(draw(A, C, D));
  assert.deepEqual(state.waypoints, [A, C]);
  assert.deepEqual(lineOf(state), [A, B, C]);
  assert.deepEqual(undo(draw(A)), restart());
  assert.deepEqual(undo(restart()), restart());
});

test("fromWaypoints(lineOf's waypoints) gives the same line as drawing them one by one", () => {
  const off: Position = [6.0005, 52.0005];
  const drawn = draw(A, C, off, D, A);
  const restored = fromWaypoints(drawn.waypoints, routing, 20);
  assert.deepEqual(lineOf(restored), lineOf(drawn));
  assert.deepEqual(restored, drawn);
});
