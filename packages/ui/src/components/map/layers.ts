import type { ExpressionSpecification, LayerSpecification } from "maplibre-gl";
import { MAP_COLORS } from "./map-colors";
import type { MapTarget } from "./map-types";

export const MAP_SOURCE_IDS = {
  transects: "padvinder-transects",
  previewLine: "padvinder-preview-line",
  waypoints: "padvinder-waypoints",
  drains: "padvinder-drains",
  importChanges: "padvinder-import-changes",
  importMoves: "padvinder-import-moves",
  location: "padvinder-location",
} as const;

/** Bottom to top. The map draws the layers in this order (`sortMapLayers`). */
export const MAP_LAYER_IDS = {
  transectsCasing: "padvinder-transects-casing",
  transectsLine: "padvinder-transects-line",
  previewLine: "padvinder-preview-line",
  waypoints: "padvinder-waypoints",
  locationAccuracy: "padvinder-location-accuracy",
  importMovesConnector: "padvinder-import-moves-connector",
  importMovesPrevious: "padvinder-import-moves-previous",
  drainsCircle: "padvinder-drains-circle",
  drainsRing: "padvinder-drains-ring",
  drainsLabel: "padvinder-drains-label",
  importChangesCircle: "padvinder-import-changes-circle",
  importChangesRing: "padvinder-import-changes-ring",
  locationHalo: "padvinder-location-halo",
  locationDot: "padvinder-location-dot",
  transectsHit: "padvinder-transects-hit",
  drainsHit: "padvinder-drains-hit",
  importChangesHit: "padvinder-import-changes-hit",
} as const;

export const MAP_HIT_LAYER_IDS = [
  MAP_LAYER_IDS.transectsHit,
  MAP_LAYER_IDS.drainsHit,
  MAP_LAYER_IDS.importChangesHit,
] as const;

/** The box around a finger in which a tap looks for drains and routes, in CSS pixels. */
export const MAP_TAP_BOX_PX = 44;

/** In OpenFreeMap's glyphs and in the fixture's. */
export const MAP_LABEL_FONT = ["Noto Sans Bold"];

const feature = (state: "hover" | "selected"): ExpressionSpecification => [
  "boolean",
  ["feature-state", state],
  false,
];
const raised: ExpressionSpecification = ["any", feature("hover"), feature("selected")];

/** How much a pulsing circle grows at its peak, in CSS pixels (`pulseDrain`). */
export const MAP_PULSE_GROW_PX = 4;

const hasRing: ExpressionSpecification = ["==", ["typeof", ["get", "ringImage"]], "string"];

const circleLayers = (
  prefix: { circle: string; ring: string },
  source: string,
): LayerSpecification[] => [
  {
    id: prefix.circle,
    type: "circle",
    source,
    paint: {
      "circle-color": ["get", "fill"],
      "circle-radius": [
        "+",
        ["get", "radius"],
        ["case", raised, 2, 0],
        ["*", ["number", ["feature-state", "pulse"], 0], MAP_PULSE_GROW_PX],
      ],
      "circle-stroke-color": ["case", raised, MAP_COLORS.accent, ["get", "stroke"]],
      "circle-stroke-width": ["case", raised, 3, ["get", "strokeWidth"]],
    },
  },
  {
    id: prefix.ring,
    type: "symbol",
    source,
    filter: hasRing,
    layout: {
      "icon-image": ["get", "ringImage"],
      "icon-allow-overlap": true,
      "icon-ignore-placement": true,
    },
  },
];

const hitCircle = (id: string, source: string): LayerSpecification => ({
  id,
  type: "circle",
  source,
  paint: { "circle-radius": 12, "circle-opacity": 0 },
});

export function transectLayers(): LayerSpecification[] {
  const source = MAP_SOURCE_IDS.transects;
  const layout = { "line-cap": "round", "line-join": "round" } as const;
  return [
    {
      id: MAP_LAYER_IDS.transectsCasing,
      type: "line",
      source,
      layout,
      paint: { "line-color": MAP_COLORS.casing, "line-width": ["case", raised, 9, 7] },
    },
    {
      id: MAP_LAYER_IDS.transectsLine,
      type: "line",
      source,
      layout,
      paint: { "line-color": ["get", "color"], "line-width": ["case", raised, 6, 4] },
    },
    {
      id: MAP_LAYER_IDS.transectsHit,
      type: "line",
      source,
      layout,
      paint: { "line-width": 14, "line-opacity": 0 },
    },
  ];
}

/** The leg the next click would add: like a transect line, at half opacity, never a target. */
export function previewLineLayers(): LayerSpecification[] {
  return [
    {
      id: MAP_LAYER_IDS.previewLine,
      type: "line",
      source: MAP_SOURCE_IDS.previewLine,
      layout: { "line-cap": "round", "line-join": "round" },
      paint: { "line-color": ["get", "color"], "line-width": 4, "line-opacity": 0.5 },
    },
  ];
}

export function waypointLayers(): LayerSpecification[] {
  return [
    {
      id: MAP_LAYER_IDS.waypoints,
      type: "circle",
      source: MAP_SOURCE_IDS.waypoints,
      paint: {
        "circle-radius": 4,
        "circle-color": MAP_COLORS.waypointFill,
        "circle-stroke-color": MAP_COLORS.accent,
        "circle-stroke-width": 2,
      },
    },
  ];
}

/** Where the person stands: a translucent circle of the accuracy under the drains, and above
 *  them a dot larger than a drain, with a thick white edge and a faint blue halo, so it is never
 *  hidden by a drain or mistaken for one. Not clickable: there is no hit layer, so a tap on the
 *  dot still finds the drain under it. */
export function locationLayers(): LayerSpecification[] {
  const source = MAP_SOURCE_IDS.location;
  const point: ExpressionSpecification = ["==", ["geometry-type"], "Point"];
  return [
    {
      id: MAP_LAYER_IDS.locationAccuracy,
      type: "fill",
      source,
      filter: ["==", ["geometry-type"], "Polygon"],
      paint: { "fill-color": MAP_COLORS.locationAccuracy },
    },
    {
      id: MAP_LAYER_IDS.locationHalo,
      type: "circle",
      source,
      filter: point,
      paint: { "circle-radius": 16, "circle-color": MAP_COLORS.locationHalo },
    },
    {
      id: MAP_LAYER_IDS.locationDot,
      type: "circle",
      source,
      filter: point,
      paint: {
        "circle-radius": 9,
        "circle-color": MAP_COLORS.location,
        "circle-stroke-color": MAP_COLORS.casing,
        "circle-stroke-width": 3,
      },
    },
  ];
}

export function drainLayers(): LayerSpecification[] {
  const source = MAP_SOURCE_IDS.drains;
  const [circle, ring] = circleLayers(
    {
      circle: MAP_LAYER_IDS.drainsCircle,
      ring: MAP_LAYER_IDS.drainsRing,
    },
    source,
  ) as [LayerSpecification, LayerSpecification];
  return [
    circle,
    ring,
    {
      id: MAP_LAYER_IDS.drainsLabel,
      type: "symbol",
      source,
      filter: ["==", ["typeof", ["get", "label"]], "string"],
      layout: {
        "text-field": ["get", "label"],
        "text-font": MAP_LABEL_FONT,
        "text-size": 11,
        "text-allow-overlap": true,
        "text-ignore-placement": true,
      },
      paint: { "text-color": ["get", "labelColor"] },
    },
    hitCircle(MAP_LAYER_IDS.drainsHit, source),
  ];
}

export function importLayers(): LayerSpecification[] {
  const [circle, ring] = circleLayers(
    {
      circle: MAP_LAYER_IDS.importChangesCircle,
      ring: MAP_LAYER_IDS.importChangesRing,
    },
    MAP_SOURCE_IDS.importChanges,
  ) as [LayerSpecification, LayerSpecification];
  return [
    {
      id: MAP_LAYER_IDS.importMovesConnector,
      type: "line",
      source: MAP_SOURCE_IDS.importMoves,
      filter: ["==", ["get", "kind"], "connector"],
      paint: {
        "line-color": MAP_COLORS.importChanged,
        "line-width": 2,
        "line-dasharray": [2, 2],
      },
    },
    {
      id: MAP_LAYER_IDS.importMovesPrevious,
      type: "symbol",
      source: MAP_SOURCE_IDS.importMoves,
      filter: ["==", ["get", "kind"], "previous"],
      layout: {
        "icon-image": ["get", "ringImage"],
        "icon-allow-overlap": true,
        "icon-ignore-placement": true,
      },
    },
    circle,
    ring,
    hitCircle(MAP_LAYER_IDS.importChangesHit, MAP_SOURCE_IDS.importChanges),
  ];
}

/** Puts layers, however they were collected, in the order of `MAP_LAYER_IDS`. */
export function sortMapLayers(layers: readonly LayerSpecification[]): LayerSpecification[] {
  const order: string[] = Object.values(MAP_LAYER_IDS);
  return [...layers].sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id));
}

type QueriedFeature = { layer: { id: string }; properties: Record<string, unknown> | null };

/** What the pointer is over: a drain or import change wins over a transect line. */
export function targetFromFeatures(
  features: readonly QueriedFeature[] | undefined,
): MapTarget | null {
  if (!features) return null;
  const find = (...ids: string[]) => features.find((f) => ids.includes(f.layer.id));
  const idOf = (f: QueriedFeature | undefined) => {
    const id = f?.properties?.id;
    return typeof id === "string" ? id : null;
  };
  const point = find(MAP_LAYER_IDS.drainsHit, MAP_LAYER_IDS.importChangesHit);
  const pointId = idOf(point);
  if (point && pointId !== null) {
    return {
      kind: point.layer.id === MAP_LAYER_IDS.drainsHit ? "drain" : "importChange",
      id: pointId,
    };
  }
  const line = find(MAP_LAYER_IDS.transectsHit);
  const lineId = idOf(line);
  return lineId !== null ? { kind: "transect", id: lineId } : null;
}

export type TapCandidate = {
  layerId: string;
  id: string;
  /** Where a point feature lies on screen; absent for a line. */
  pixel?: { x: number; y: number };
};

/** What a tap in the box chose: the drain or import change nearest to the finger, else the first
 *  route, else nothing. */
export function pickTapTarget(
  candidates: readonly TapCandidate[],
  tap: { x: number; y: number },
): MapTarget | null {
  let nearest: { candidate: TapCandidate; distance: number } | null = null;
  for (const candidate of candidates) {
    const isPoint =
      candidate.layerId === MAP_LAYER_IDS.drainsHit ||
      candidate.layerId === MAP_LAYER_IDS.importChangesHit;
    if (!isPoint || !candidate.pixel) continue;
    const distance = Math.hypot(candidate.pixel.x - tap.x, candidate.pixel.y - tap.y);
    if (!nearest || distance < nearest.distance) nearest = { candidate, distance };
  }
  if (nearest) {
    const { layerId, id } = nearest.candidate;
    return { kind: layerId === MAP_LAYER_IDS.drainsHit ? "drain" : "importChange", id };
  }
  const line = candidates.find((c) => c.layerId === MAP_LAYER_IDS.transectsHit);
  return line ? { kind: "transect", id: line.id } : null;
}
