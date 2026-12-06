import type { Feature, FeatureCollection, LineString, Point, Position } from "geojson";
import { MAP_IMAGE_IDS } from "./dashed-ring";
import { MAP_COLORS } from "./map-colors";
import type {
  MapBounds,
  MapDrain,
  MapImportChange,
  MapImportChangeKind,
  MapPosition,
  MapPreviewLine,
  MapTransect,
} from "./map-types";

/** Resolved paint values: the layer expressions only `get` them. */
export type DrainFeatureProperties = {
  id: string;
  fill: string;
  stroke: string;
  strokeWidth: number;
  radius: number;
  label: string | null;
  /** Dark on a white fill, white on a coloured one. */
  labelColor: string;
  ringImage: string | null;
};
export type TransectFeatureProperties = { id: string; color: string };
export type WaypointFeatureProperties = { id: string };
export type PreviewLineFeatureProperties = { id: string; color: string };
export type ImportMoveFeatureProperties =
  | { id: string; kind: "connector" }
  | { id: string; kind: "previous"; ringImage: string };

const NO_FILL = "rgba(0,0,0,0)";

const toPosition = (p: MapPosition): Position => [p.longitude, p.latitude];

const point = <P>(position: MapPosition, properties: P): Feature<Point, P> => ({
  type: "Feature",
  geometry: { type: "Point", coordinates: toPosition(position) },
  properties,
});

const collection = <G extends Point | LineString, P>(
  features: Feature<G, P>[],
): FeatureCollection<G, P> => ({ type: "FeatureCollection", features });

/** How a drain is drawn, on the map and in `DrainMarker`. */
export function drainProperties(drain: Omit<MapDrain, "position">): DrainFeatureProperties {
  const color = drain.color ?? null;
  const base = { id: drain.id, label: null, labelColor: MAP_COLORS.label, ringImage: null };
  switch (drain.variant) {
    case "plain": {
      const fill = color ?? MAP_COLORS.noTransectFill;
      if (drain.farFromStreet) {
        return { ...base, fill, stroke: MAP_COLORS.farFromStreetRing, strokeWidth: 3, radius: 6 };
      }
      return color
        ? { ...base, fill, stroke: MAP_COLORS.drainRing, strokeWidth: 1.5, radius: 6 }
        : { ...base, fill, stroke: MAP_COLORS.noTransectRing, strokeWidth: 2, radius: 6 };
    }
    case "numbered":
      return {
        ...base,
        label: typeof drain.number === "number" ? String(drain.number) : null,
        labelColor: color ? MAP_COLORS.label : MAP_COLORS.accent,
        fill: color ?? MAP_COLORS.noTransectFill,
        stroke: color ? MAP_COLORS.drainRing : MAP_COLORS.noTransectRing,
        strokeWidth: color ? 1.5 : 2,
        radius: 9,
        ...(drain.next ? { stroke: MAP_COLORS.accent, strokeWidth: 4, radius: 12 } : {}),
      };
    case "along":
      return {
        ...base,
        fill: MAP_COLORS.noTransectFill,
        stroke: MAP_COLORS.noTransectRing,
        strokeWidth: 0,
        radius: 6,
        ringImage: MAP_IMAGE_IDS.ringDark,
      };
    case "muted":
      return {
        ...base,
        fill: MAP_COLORS.muted,
        stroke: MAP_COLORS.drainRing,
        strokeWidth: 1,
        radius: 5,
      };
  }
}

export function drainFeatures(
  drains: readonly MapDrain[],
): FeatureCollection<Point, DrainFeatureProperties> {
  return collection(drains.map((drain) => point(drain.position, drainProperties(drain))));
}

export function transectFeatures(
  transects: readonly MapTransect[],
): FeatureCollection<LineString, TransectFeatureProperties> {
  return collection(
    transects.map((transect) => ({
      type: "Feature",
      geometry: { type: "LineString", coordinates: transect.line },
      properties: { id: transect.id, color: transect.muted ? MAP_COLORS.muted : transect.color },
    })),
  );
}

const IMPORT_FILLS: Record<MapImportChangeKind, string> = {
  new: MAP_COLORS.importNew,
  changed: MAP_COLORS.importChanged,
  unchanged: MAP_COLORS.importUnchanged,
  missing: NO_FILL,
};

export function importChangeFeatures(
  changes: readonly MapImportChange[],
): FeatureCollection<Point, DrainFeatureProperties> {
  return collection(
    changes.map((change) => {
      const missing = change.change === "missing";
      return point(change.position, {
        id: change.id,
        fill: IMPORT_FILLS[change.change],
        stroke: MAP_COLORS.drainRing,
        strokeWidth: missing ? 0 : 1.5,
        radius: 6,
        label: null,
        labelColor: MAP_COLORS.label,
        ringImage: missing ? MAP_IMAGE_IDS.ringGrey : null,
      });
    }),
  );
}

export function importMoveFeatures(
  changes: readonly MapImportChange[],
): FeatureCollection<LineString | Point, ImportMoveFeatureProperties> {
  const features: Feature<LineString | Point, ImportMoveFeatureProperties>[] = [];
  for (const change of changes) {
    const previous = change.previousPosition;
    if (!previous) continue;
    features.push({
      type: "Feature",
      geometry: {
        type: "LineString",
        coordinates: [toPosition(previous), toPosition(change.position)],
      },
      properties: { id: change.id, kind: "connector" },
    });
    features.push(
      point<ImportMoveFeatureProperties>(previous, {
        id: change.id,
        kind: "previous",
        ringImage: MAP_IMAGE_IDS.ringOrange,
      }),
    );
  }
  return { type: "FeatureCollection", features };
}

export function waypointFeatures(
  waypoints: readonly MapPosition[],
): FeatureCollection<Point, WaypointFeatureProperties> {
  return collection(waypoints.map((waypoint, index) => point(waypoint, { id: `w${index}` })));
}

export function previewLineFeatures(
  preview: MapPreviewLine | null,
): FeatureCollection<LineString, PreviewLineFeatureProperties> {
  if (!preview || preview.line.length < 2) return { type: "FeatureCollection", features: [] };
  return {
    type: "FeatureCollection",
    features: [
      {
        type: "Feature",
        geometry: { type: "LineString", coordinates: [...preview.line] },
        properties: { id: "preview", color: preview.color },
      },
    ],
  };
}

export function mapBounds(input: {
  waypoints?: readonly MapPosition[];
  drains?: readonly MapDrain[];
  transects?: readonly MapTransect[];
  importChanges?: readonly MapImportChange[];
}): MapBounds | null {
  const positions: Position[] = [];
  for (const drain of input.drains ?? []) positions.push(toPosition(drain.position));
  for (const transect of input.transects ?? []) positions.push(...transect.line);
  for (const waypoint of input.waypoints ?? []) positions.push(toPosition(waypoint));
  for (const change of input.importChanges ?? []) {
    positions.push(toPosition(change.position));
    if (change.previousPosition) positions.push(toPosition(change.previousPosition));
  }
  if (positions.length === 0) return null;
  let west = Infinity;
  let south = Infinity;
  let east = -Infinity;
  let north = -Infinity;
  for (const [longitude, latitude] of positions) {
    if (longitude === undefined || latitude === undefined) continue;
    west = Math.min(west, longitude);
    east = Math.max(east, longitude);
    south = Math.min(south, latitude);
    north = Math.max(north, latitude);
  }
  return [west, south, east, north];
}
