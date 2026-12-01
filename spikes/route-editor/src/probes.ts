import type { FeatureCollection, LineString, Position } from "geojson";

export type Probes = {
  street: Position;
  streetFar: Position;
  midSegment: Position;
  offNetwork: Position;
  disconnected: Position | null;
  deadEnd: Position;
};

const R = 6371008.8;
const rad = (d: number) => (d * Math.PI) / 180;
export function meters(a: Position, b: Position): number {
  const dLat = rad(b[1]! - a[1]!);
  const dLon = rad(b[0]! - a[0]!);
  const h =
    Math.sin(dLat / 2) ** 2 + Math.cos(rad(a[1]!)) * Math.cos(rad(b[1]!)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}
export const key = (p: Position) => `${p[0]},${p[1]}`;
export function lineMeters(line: Position[]): number {
  let total = 0;
  for (let i = 1; i < line.length; i++) total += meters(line[i - 1]!, line[i]!);
  return total;
}

type Graph = { positions: Map<string, Position>; edges: Map<string, Map<string, number>> };
export function graphOf(network: FeatureCollection<LineString>): Graph {
  const positions = new Map<string, Position>();
  const edges = new Map<string, Map<string, number>>();
  const edge = (a: string, b: string, d: number) => {
    if (!edges.has(a)) edges.set(a, new Map());
    edges.get(a)!.set(b, d);
  };
  for (const feature of network.features) {
    const c = feature.geometry.coordinates;
    c.forEach((p) => positions.set(key(p), p));
    for (let i = 1; i < c.length; i++) {
      const d = meters(c[i - 1]!, c[i]!);
      edge(key(c[i - 1]!), key(c[i]!), d);
      edge(key(c[i]!), key(c[i - 1]!), d);
    }
  }
  return { positions, edges };
}

/** Our own shortest path length in meters (plain Dijkstra), to check the library's routes. */
export function shortestMeters(graph: Graph, from: Position, to: Position): number | null {
  const distance = new Map<string, number>([[key(from), 0]]);
  const done = new Set<string>();
  for (;;) {
    let best: string | null = null;
    for (const [k, d] of distance) if (!done.has(k) && (best === null || d < distance.get(best)!)) best = k;
    if (best === null) return null;
    if (best === key(to)) return distance.get(best)!;
    done.add(best);
    for (const [next, d] of graph.edges.get(best) ?? []) {
      const total = distance.get(best)! + d;
      if (total < (distance.get(next) ?? Infinity)) distance.set(next, total);
    }
  }
}

function components(graph: Graph): string[][] {
  const seen = new Set<string>();
  const result: string[][] = [];
  for (const start of graph.positions.keys()) {
    if (seen.has(start)) continue;
    const part = [start];
    seen.add(start);
    for (let i = 0; i < part.length; i++)
      for (const next of graph.edges.get(part[i]!)?.keys() ?? [])
        if (!seen.has(next)) {
          seen.add(next);
          part.push(next);
        }
    result.push(part);
  }
  return result.sort((a, b) => b.length - a.length);
}

/** The click targets of the checks, found from the plain S network and its box. */
export function pickProbes(
  network: FeatureCollection<LineString>,
  center: Position,
  halfSizeMeters: number,
  dense: FeatureCollection<LineString> = network,
): Probes {
  const graph = graphOf(network);
  const parts = components(graph);
  const main = parts[0]!.map((k) => graph.positions.get(k)!);
  const degree = (p: Position) => graph.edges.get(key(p))?.size ?? 0;
  const nearest = (target: Position, from: Position[]) =>
    from.reduce((best, p) => (meters(p, target) < meters(best, target) ? p : best));

  const street = nearest(
    center,
    main.filter((p) => degree(p) >= 3),
  );
  const streetFar = main
    .filter((p) => degree(p) >= 3)
    .reduce((best, p) =>
      Math.abs(meters(p, street) - 350) < Math.abs(meters(best, street) - 350) ? p : best,
    );
  const longest = network.features
    .filter((f) => f.properties?.highway === "residential" && f.geometry.coordinates.length === 2)
    .reduce((best, f) =>
      lineMeters(f.geometry.coordinates) > lineMeters(best.geometry.coordinates) ? f : best,
    );
  const [a, b] = longest.geometry.coordinates as [Position, Position];
  const midSegment: Position = [(a[0]! + b[0]!) / 2, (a[1]! + b[1]!) / 2];

  // A grid over the box; the cell farthest from every network coordinate and every segment.
  const all = dense.features.flatMap((f) => f.geometry.coordinates);
  const dLat = (halfSizeMeters / R) * (180 / Math.PI);
  const dLon = dLat / Math.cos(rad(center[1]!));
  let offNetwork: Position = center;
  let offDistance = 0;
  for (let i = -15; i <= 15; i++)
    for (let j = -15; j <= 15; j++) {
      const p: Position = [center[0]! + (dLon * i) / 16, center[1]! + (dLat * j) / 16];
      let min = Infinity;
      for (const q of all) {
        const d = meters(p, q);
        if (d < min) min = d;
        if (min < offDistance) break;
      }
      if (min > offDistance) {
        offDistance = min;
        offNetwork = p;
      }
    }

  const inBox = (p: Position) =>
    Math.abs(p[0]! - center[0]!) < dLon && Math.abs(p[1]! - center[1]!) < dLat;
  const small = parts
    .slice(1)
    .reverse()
    .find((part) => part.some((k) => inBox(graph.positions.get(k)!)));
  const disconnected = small
    ? nearest(center, small.map((k) => graph.positions.get(k)!).filter(inBox))
    : null;

  const deadEnd = nearest(
    street,
    main.filter((p) => degree(p) === 1 && inBox(p) && meters(p, street) > 80),
  );
  return { street, streetFar, midSegment, offNetwork, disconnected, deadEnd };
}
