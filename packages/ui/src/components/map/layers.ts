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
} as const;

/** Bottom to top. The map draws the layers in this order (`sortMapLayers`). */
export const MAP_LAYER_IDS = {
  transectsCasing: "padvinder-transects-casing",
  transectsLine: "padvinder-transects-line",
  previewLine: "padvinder-preview-line",
  waypoints: "padvinder-waypoints",
  importMovesConnector: "padvinder-import-moves-connector",
  importMovesPrevious: "padvinder-import-moves-previous",
  drainsCircle: "padvinder-drains-circle",
  drainsRing: "padvinder-drains-ring",
  drainsLabel: "padvinder-drains-label",
  importChangesCircle: "padvinder-import-changes-circle",
  importChangesRing: "padvinder-import-changes-ring",
  transectsHit: "padvinder-transects-hit",
  drainsHit: "padvinder-drains-hit",
  importChangesHit: "padvinder-import-changes-hit",
} as const;

export const MAP_HIT_LAYER_IDS = [
  MAP_LAYER_IDS.transectsHit,
  MAP_LAYER_IDS.drainsHit,
  MAP_LAYER_IDS.importChangesHit,
] as const;

/** In OpenFreeMap's glyphs and in the fixture's. */
export const MAP_LABEL_FONT = ["Noto Sans Bold"];

const feature = (state: "hover" | "selected"): ExpressionSpecification => [
  "boolean",
  ["feature-state", state],
  false,
];
const raised: ExpressionSpecification = ["any", feature("hover"), feature("selected")];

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
      "circle-radius": ["+", ["get", "radius"], ["case", raised, 2, 0]],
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
