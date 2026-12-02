// The only module that imports the routing libraries (docs/superpowers/proofs/2026-12-route-editor-proof.md):
// our own click handling on the snap mode's exported `Routing`, with `terra-route` as its route finder.
import type { StreetNetwork } from "@padvinder/contracts";
import type { Position } from "geojson";
import { Routing } from "terra-draw-route-snap-mode";
import type { RouteFinder as RoutingRouteFinder } from "terra-draw-route-snap-mode";
import { TerraRoute, createCheapRuler } from "terra-route";
import type { RouteFinder } from "./route-state";

/**
 * A click snaps to the network within `snapPixels` on the screen, never less than
 * `densifySpacingM`; the network gets a coordinate at least every `densifySpacingM`.
 */
export const ROUTE_EDITOR_SETTINGS = Object.freeze({ snapPixels: 15, densifySpacingM: 10 });

/** The snap distance in meters at a zoom of `metersPerPixel`. */
export function snapMetersAt(metersPerPixel: number): number {
  return Math.max(
    ROUTE_EDITOR_SETTINGS.snapPixels * metersPerPixel,
    ROUTE_EDITOR_SETTINGS.densifySpacingM,
  );
}

function middleLatitude(network: StreetNetwork): number {
  let min = Number.POSITIVE_INFINITY;
  let max = Number.NEGATIVE_INFINITY;
  for (const feature of network.features) {
    for (const position of feature.geometry.coordinates) {
      min = Math.min(min, position[1]!);
      max = Math.max(max, position[1]!);
    }
  }
  return (min + max) / 2;
}

/**
 * Adds evenly spaced coordinates between neighbours more than `spacingM` apart, so a click in the
 * middle of a long straight street still lands on the network. Every original coordinate stays as
 * it is, so crossings still share a coordinate and the server still matches each edge to its street.
 */
export function densifyNetwork(network: StreetNetwork, spacingM: number): StreetNetwork {
  if (network.features.length === 0) return network;
  const kilometers = createCheapRuler(middleLatitude(network));
  return {
    ...network,
    features: network.features.map((feature) => {
      const original = feature.geometry.coordinates;
      const coordinates: [number, number][] = [original[0]!];
      for (let i = 1; i < original.length; i++) {
        const a = original[i - 1]!;
        const b = original[i]!;
        const parts = Math.ceil((kilometers(a, b) * 1000) / spacingM);
        for (let k = 1; k < parts; k++) {
          coordinates.push([
            a[0] + ((b[0] - a[0]) * k) / parts,
            a[1] + ((b[1] - a[1]) * k) / parts,
          ]);
        }
        coordinates.push(b);
      }
      return { ...feature, geometry: { ...feature.geometry, coordinates } };
    }),
  };
}

const NO_NETWORK: RouteFinder = { snap: () => null, route: () => null };

/** Builds the route graph and the index of network coordinates once, for one network. */
export function createRouteFinder(network: StreetNetwork): RouteFinder {
  if (network.features.length === 0) return NO_NETWORK;
  const dense = densifyNetwork(network, ROUTE_EDITOR_SETTINGS.densifySpacingM);
  const terraRoute = new TerraRoute({
    distanceMeasurement: createCheapRuler(middleLatitude(dense)),
  });
  // The `Routing` constructor does not call `setNetwork`, so the graph is built here first.
  terraRoute.buildRouteGraph(dense);
  // TerraRoute 0.0.19 does not have the method names of the snap mode's route finder.
  const routeFinder: RoutingRouteFinder = {
    getRoute: (a, b) => terraRoute.getRoute(a, b),
    setNetwork: (n) => terraRoute.buildRouteGraph(n),
    expandNetwork: (n) => terraRoute.expandRouteGraph(n),
  };
  const routing = new Routing({ network: dense, useCache: true, routeFinder });
  // terra-route adds a node for every position it does not know, and then searches the whole
  // network for it, so only network coordinates are routed; anything else gets a straight leg.
  // A saved waypoint may have been a densified coordinate that a wider network puts a few
  // millimeters elsewhere, so each end first takes the network coordinate within a few
  // centimeters; route-state sets the leg's ends back to the exact waypoints.
  const coordinates = new Set(
    dense.features.flatMap((feature) => feature.geometry.coordinates.map(positionKey)),
  );
  const onNetwork = (position: Position): Position | null => {
    const nearest =
      routing.getClosestNetworkCoordinates(position, 1, SAME_COORDINATE_M / 1000)[0] ?? null;
    return nearest && coordinates.has(positionKey(nearest)) ? nearest : null;
  };
  return {
    // geokdbush measures in kilometers.
    snap: (click, maxMeters) =>
      routing.getClosestNetworkCoordinates(click, 1, maxMeters / 1000)[0] ?? null,
    route: (from, to) => {
      const start = onNetwork(from);
      const end = onNetwork(to);
      return start && end ? (routing.getRoute(start, end)?.geometry.coordinates ?? null) : null;
    },
  };
}

/** How far a position may lie from a network coordinate and still be routed from it. */
const SAME_COORDINATE_M = 0.05;

const positionKey = (position: Position) => `${position[0]},${position[1]}`;
