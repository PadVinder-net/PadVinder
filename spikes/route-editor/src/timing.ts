import type { FeatureCollection, LineString, Position } from "geojson";
import type { RoutingInterface } from "terra-draw-route-snap-mode";

export type RouteTimes = { medianMs: number; p95Ms: number; maxMs: number; nullRoutes: number };

function mulberry32(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function randomPairs(
  network: FeatureCollection<LineString>,
  count = 200,
  seed = 20261201,
): [Position, Position][] {
  const random = mulberry32(seed);
  const pick = (): Position => {
    const feature = network.features[Math.floor(random() * network.features.length)]!;
    const coordinates = feature.geometry.coordinates;
    return coordinates[Math.floor(random() * coordinates.length)]!;
  };
  return Array.from({ length: count }, () => [pick(), pick()]);
}

export function timeRoutes(
  routing: RoutingInterface,
  pairs: [Position, Position][],
): RouteTimes & { routes: (string | null)[] } {
  const times: number[] = [];
  const routes: (string | null)[] = [];
  let nullRoutes = 0;
  for (const [a, b] of pairs) {
    const start = performance.now();
    const route = routing.getRoute(a, b);
    times.push(performance.now() - start);
    if (!route) nullRoutes++;
    routes.push(route ? JSON.stringify(route.geometry.coordinates) : null);
  }
  times.sort((x, y) => x - y);
  const at = (q: number) => times[Math.min(times.length - 1, Math.floor(q * times.length))]!;
  return { medianMs: at(0.5), p95Ms: at(0.95), maxMs: times[times.length - 1]!, nullRoutes, routes };
}
