import type { StreetNetwork } from "@padvinder/contracts";

// A made-up network of five segments in a field near nothing in particular: a street
// A–B–C, a side street B–E, a path C–F and a path G–H that connects to nothing.
export const NETWORK_POINTS = {
  A: [5.0, 52.0],
  B: [5.002, 52.0],
  C: [5.004, 52.0],
  E: [5.002, 52.002],
  F: [5.004, 52.002],
  G: [5.01, 52.01],
  H: [5.011, 52.01],
} satisfies Record<string, [number, number]>;

const segment = (
  from: [number, number],
  to: [number, number],
  highway: string,
  name: string | null,
): StreetNetwork["features"][number] => ({
  type: "Feature",
  geometry: { type: "LineString", coordinates: [from, to] },
  properties: { highway, name },
});

const { A, B, C, E, F, G, H } = NETWORK_POINTS;

export const routeEditorTestNetwork: StreetNetwork = {
  type: "FeatureCollection",
  features: [
    segment(A, B, "residential", "Voorbeeldstraat"),
    segment(B, C, "residential", "Voorbeeldstraat"),
    segment(B, E, "residential", "Zijstraat"),
    segment(C, F, "footway", null),
    segment(G, H, "footway", null),
  ],
};
