import type { FeatureCollection, LineString } from "geojson";
import { Routing } from "terra-draw-route-snap-mode";
import type { RouteFinder } from "terra-draw-route-snap-mode";
import { TerraRoute, createCheapRuler } from "terra-route";

export type Distance = "haversine" | "cheapRuler";

export function buildRouting(
  network: FeatureCollection<LineString>,
  distance: Distance,
  useCache = true,
): { routing: Routing; graphMs: number; indexMs: number } {
  const terraRoute = new TerraRoute(
    distance === "cheapRuler" ? { distanceMeasurement: createCheapRuler(52.14) } : undefined,
  );
  const graphStart = performance.now();
  terraRoute.buildRouteGraph(network);
  const graphMs = performance.now() - graphStart;

  // TerraRoute 0.0.19 does not have the method names of the snap mode's RouteFinder.
  const routeFinder: RouteFinder = {
    getRoute: (a, b) => terraRoute.getRoute(a, b),
    setNetwork: (n) => terraRoute.buildRouteGraph(n),
    expandNetwork: (n) => terraRoute.expandRouteGraph(n),
  };
  const indexStart = performance.now();
  const routing = new Routing({ network, useCache, routeFinder });
  const indexMs = performance.now() - indexStart;
  return { routing, graphMs, indexMs };
}
