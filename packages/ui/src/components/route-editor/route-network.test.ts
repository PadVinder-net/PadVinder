import type { StreetNetwork } from "@padvinder/contracts";
import type { Position } from "geojson";
import { describe, expect, test } from "vitest";
import { distanceM } from "../../lib/along-line";
import { NETWORK_POINTS, routeEditorTestNetwork } from "./route-editor-fixtures";
import {
  ROUTE_EDITOR_SETTINGS,
  createRouteFinder,
  densifyNetwork,
  snapMetersAt,
} from "./route-network";

const { A, B, C, E, F, G, H } = NETWORK_POINTS;
const onNetwork = (network: StreetNetwork) =>
  new Set(network.features.flatMap((f) => f.geometry.coordinates.map((p) => p.join(","))));

test("routes along a hand-made network of five segments and snaps within the meters given", () => {
  const finder = createRouteFinder(routeEditorTestNetwork);

  // 5 m north of A snaps to A; 30 m north of A is beyond 25 m.
  const nearA: Position = [A[0], A[1] + 5 / 111_250];
  expect(finder.snap(nearA, 25)).toEqual(A);
  expect(finder.snap([A[0], A[1] + 30 / 111_250], 25)).toBeNull();
  // Halfway along A–B, densifying gives a coordinate within a few meters.
  const halfway: Position = [(A[0] + B[0]) / 2, A[1] + 2 / 111_250];
  const snapped = finder.snap(halfway, 10);
  expect(snapped).not.toBeNull();
  expect(distanceM(halfway, snapped!)).toBeLessThan(6);
  expect(finder.route(snapped!, C)).not.toBeNull();

  // A to F goes A–B–C–F, every coordinate on the (densified) network.
  const route = finder.route(A, F)!;
  expect(route[0]).toEqual(A);
  expect(route.at(-1)).toEqual(F);
  const keys = route.map((p) => p.join(","));
  expect(keys).toContain(B.join(","));
  expect(keys).toContain(C.join(","));
  const dense = onNetwork(densifyNetwork(routeEditorTestNetwork, 10));
  for (const key of keys) expect(dense.has(key)).toBe(true);

  // E to C goes over B.
  expect(finder.route(E, C)!.map((p) => p.join(","))).toContain(B.join(","));
  // The unconnected path has no route to the rest.
  expect(finder.route(A, G)).toBeNull();
  expect(finder.route(G, H)!.at(-1)).toEqual(H);
  // A position off the network is not routed.
  const offNetwork: Position = [A[0], A[1] + 0.001];
  expect(finder.route(A, offNetwork)).toBeNull();
  expect(finder.route(offNetwork, A)).toBeNull();
});

test("routes from a saved waypoint a centimeter from a network coordinate", () => {
  const finder = createRouteFinder(routeEditorTestNetwork);
  // A densified coordinate halfway along A–B, as a wider network might now place it.
  const dense = densifyNetwork(routeEditorTestNetwork, ROUTE_EDITOR_SETTINGS.densifySpacingM);
  const coordinate = dense.features[0]!.geometry.coordinates[7]!;
  const saved: Position = [coordinate[0], coordinate[1] + 0.01 / 111_250];
  expect(finder.snap(saved, 0.001)).toBeNull(); // not a coordinate of this network
  const route = finder.route(saved, C);
  expect(route).not.toBeNull();
  expect(route![0]).toEqual(coordinate);
  expect(route!.at(-1)).toEqual(C);
  expect(finder.route(C, saved)!.at(-1)).toEqual(coordinate);
  // Half a meter away is not the same coordinate.
  expect(finder.route([coordinate[0], coordinate[1] + 0.5 / 111_250], C)).toBeNull();
});

test("densifying keeps every original coordinate and leaves no gap above the spacing", () => {
  const spacing = 10;
  const dense = densifyNetwork(routeEditorTestNetwork, spacing);
  expect(dense.features).toHaveLength(routeEditorTestNetwork.features.length);
  dense.features.forEach((feature, i) => {
    const original = routeEditorTestNetwork.features[i]!;
    expect(feature.properties).toEqual(original.properties);
    const coordinates = feature.geometry.coordinates;
    // The originals, unchanged and in order: the first and last coordinates, and each one again.
    expect(coordinates[0]).toEqual(original.geometry.coordinates[0]);
    expect(coordinates.at(-1)).toEqual(original.geometry.coordinates.at(-1));
    let from = 0;
    for (const p of original.geometry.coordinates) {
      const at = coordinates.findIndex((q, j) => j >= from && q[0] === p[0] && q[1] === p[1]);
      expect(at).toBeGreaterThanOrEqual(from);
      from = at + 1;
    }
    for (let j = 1; j < coordinates.length; j++) {
      expect(distanceM(coordinates[j - 1]!, coordinates[j]!)).toBeLessThanOrEqual(spacing + 1e-6);
    }
    expect(coordinates.length).toBeGreaterThan(2);
  });
  // The input is not changed.
  expect(routeEditorTestNetwork.features[0]!.geometry.coordinates).toEqual([A, B]);
});

test("densifying leaves coordinates closer than the spacing alone", () => {
  const close: StreetNetwork = {
    type: "FeatureCollection",
    features: [
      {
        type: "Feature",
        geometry: { type: "LineString", coordinates: [A, [A[0], A[1] + 5 / 111_250]] },
        properties: { highway: "path", name: null },
      },
    ],
  };
  expect(densifyNetwork(close, 10)).toEqual(close);
});

test("an empty network snaps and routes nothing", () => {
  const finder = createRouteFinder({ type: "FeatureCollection", features: [] });
  expect(finder.snap(A, 1_000)).toBeNull();
  expect(finder.route(A, B)).toBeNull();
});

describe("snapMetersAt", () => {
  test("is 15 pixels in meters at the map's zoom", () => {
    expect(ROUTE_EDITOR_SETTINGS).toEqual({ snapPixels: 15, densifySpacingM: 10 });
    expect(snapMetersAt(2)).toBe(30);
    expect(snapMetersAt(1)).toBe(15);
  });

  test("is never under the densify spacing of 10 m", () => {
    expect(snapMetersAt(0.5)).toBe(10);
    expect(snapMetersAt(0)).toBe(10);
  });
});
