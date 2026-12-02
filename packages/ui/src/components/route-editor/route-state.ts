import {
  MAX_TRANSECT_LENGTH_M,
  MAX_TRANSECT_LINE_COORDINATES,
  MAX_TRANSECT_WAYPOINTS,
} from "@padvinder/contracts";
import type { Position } from "geojson";
import { lineLengthM } from "../../lib/along-line";

/** Snaps a click to the street network and routes along it. `route-network.ts` makes the real one. */
export type RouteFinder = {
  /** The nearest network coordinate within `maxMeters`, or null. */
  snap(click: Position, maxMeters: number): Position | null;
  /** The route along the network, or null when there is none. */
  route(from: Position, to: Position): Position[] | null;
};

/** The points the person placed, and between each two the leg of the line. */
export type RouteState = { waypoints: Position[]; legs: Position[][] };

/** Which transect limit a refused click would have broken. */
export type RouteLimit = "waypoints" | "coordinates" | "length";

export type AddPointResult = { state: RouteState; refused: RouteLimit | null };

export const EMPTY_ROUTE: RouteState = { waypoints: [], legs: [] };

const same = (a: Position, b: Position) => a[0] === b[0] && a[1] === b[1];

/**
 * Adds a point where the person clicked: on the network when a coordinate lies within
 * `snapMeters`, else where they clicked. The new leg follows the network, or is straight where
 * there is no route. A click that would break a transect limit changes nothing and says which.
 */
export function addPoint(
  state: RouteState,
  click: Position,
  finder: RouteFinder,
  snapMeters: number,
): AddPointResult {
  const target = finder.snap(click, snapMeters) ?? [click[0]!, click[1]!];
  const last = state.waypoints.at(-1);
  if (!last) return { state: { waypoints: [target], legs: [] }, refused: null };
  if (same(last, target)) return { state, refused: null };
  if (state.waypoints.length + 1 > MAX_TRANSECT_WAYPOINTS) return { state, refused: "waypoints" };

  const route = finder.route(last, target);
  const leg = route && route.length >= 2 ? [last, ...route.slice(1, -1), target] : [last, target];
  const next: RouteState = { waypoints: [...state.waypoints, target], legs: [...state.legs, leg] };
  const line = lineOf(next);
  if (line.length > MAX_TRANSECT_LINE_COORDINATES) return { state, refused: "coordinates" };
  if (lineLengthM(line) > MAX_TRANSECT_LENGTH_M) return { state, refused: "length" };
  return { state: next, refused: null };
}

/**
 * The leg a click at `pointer` would add, for showing it before the click: the same snapping and
 * routing as `addPoint`. Null before the first point, on the last point, and where the click
 * would be refused by a limit.
 */
export function previewLeg(
  state: RouteState,
  pointer: Position,
  finder: RouteFinder,
  snapMeters: number,
): Position[] | null {
  if (state.waypoints.length === 0) return null;
  const result = addPoint(state, pointer, finder, snapMeters);
  if (result.refused || result.state === state) return null;
  return result.state.legs.at(-1) ?? null;
}

/** Drops the last point and its leg. */
export function undo(state: RouteState): RouteState {
  if (state.waypoints.length <= 1) return EMPTY_ROUTE;
  return { waypoints: state.waypoints.slice(0, -1), legs: state.legs.slice(0, -1) };
}

/** The legs joined, without repeating the coordinate two legs share; empty below two points. */
export function lineOf(state: RouteState): Position[] {
  return state.legs.flatMap((leg, index) => (index === 0 ? leg : leg.slice(1)));
}

/**
 * Splits a saved line at its waypoints, so it comes back exactly as it was saved, whatever the
 * network is now. Each waypoint splits at its first coordinate after the previous one; the first
 * must be the line's first coordinate and the last its last. Null when that fails.
 */
export function fromSaved(waypoints: Position[], line: Position[]): RouteState | null {
  if (waypoints.length === 0) return line.length === 0 ? EMPTY_ROUTE : null;
  if (waypoints.length < 2 || line.length < 2 || !same(waypoints[0]!, line[0]!)) return null;
  const legs: Position[][] = [];
  let from = 0;
  for (let i = 1; i < waypoints.length; i++) {
    const isLast = i === waypoints.length - 1;
    let to = -1;
    if (isLast) {
      if (same(waypoints[i]!, line.at(-1)!) && line.length - 1 > from) to = line.length - 1;
    } else {
      for (let j = from + 1; j < line.length - 1; j++) {
        if (same(waypoints[i]!, line[j]!)) {
          to = j;
          break;
        }
      }
    }
    if (to < 0) return null;
    legs.push(line.slice(from, to + 1));
    from = to;
  }
  return { waypoints: [...waypoints], legs };
}

/** Rebuilds a route by adding each waypoint again: the fallback when `fromSaved` fails. */
export function fromWaypoints(
  waypoints: Position[],
  finder: RouteFinder,
  snapMeters: number,
): RouteState {
  return waypoints.reduce(
    (state, point) => addPoint(state, point, finder, snapMeters).state,
    EMPTY_ROUTE,
  );
}
