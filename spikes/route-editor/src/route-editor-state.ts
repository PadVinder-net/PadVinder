import type { Feature, LineString, Position } from "geojson";

export type Leg = { coordinates: Position[]; straight: boolean };
export type RouteState = { waypoints: Position[]; legs: Leg[] };

/** The two methods of the snap mode's exported RoutingInterface that the editor needs. */
export type RoutingLike = {
  getRoute: (start: Position, end: Position) => Feature<LineString> | null;
  /** maxDistance is in kilometers (geokdbush). */
  getClosestNetworkCoordinates: (
    coordinate: Position,
    maxResults: number,
    maxDistance: number,
  ) => Position[];
};

const same = (a: Position, b: Position) => a[0] === b[0] && a[1] === b[1];

export function restart(): RouteState {
  return { waypoints: [], legs: [] };
}

export function addPoint(
  state: RouteState,
  click: Position,
  routing: RoutingLike,
  snapMeters: number,
): RouteState {
  const snapped = routing.getClosestNetworkCoordinates(click, 1, snapMeters / 1000)[0];
  const point: Position = snapped ?? [click[0]!, click[1]!];
  const last = state.waypoints.at(-1);
  if (!last) return { waypoints: [point], legs: [] };
  if (same(last, point)) return state;
  const route = snapped ? routing.getRoute(last, point) : null;
  const coordinates = route?.geometry.coordinates;
  const leg: Leg =
    coordinates && coordinates.length >= 2
      ? { coordinates, straight: false }
      : { coordinates: [last, point], straight: true };
  return { waypoints: [...state.waypoints, point], legs: [...state.legs, leg] };
}

export function undo(state: RouteState): RouteState {
  return { waypoints: state.waypoints.slice(0, -1), legs: state.legs.slice(0, -1) };
}

/** Rebuilds the route from stored waypoints. They are already snapped, so they are kept as they are. */
export function fromWaypoints(
  waypoints: Position[],
  routing: RoutingLike,
  snapMeters: number,
): RouteState {
  return waypoints.reduce((state, point) => addPoint(state, point, routing, snapMeters), restart());
}

export function lineOf(state: RouteState): Position[] {
  if (state.legs.length === 0) return [...state.waypoints];
  return state.legs.flatMap((leg, index) => (index === 0 ? leg.coordinates : leg.coordinates.slice(1)));
}
