import type { Position } from "geojson";
import type { MapBounds } from "./base-map";

export type MapPosition = { longitude: number; latitude: number };
export type { MapBounds } from "./base-map";
export type MapInitialView =
  | { bounds: MapBounds; padding?: number }
  | { center: MapPosition; zoom: number; bearing?: number };
/** Where a map looks. */
export type MapCamera = { center: MapPosition; zoom: number; bearing: number };
/** Where the person stands, as the phone reports it: the dot and the circle of its accuracy. */
export type MapLocation = { position: MapPosition; accuracyM: number };

/** plain: the drains page. numbered: walking order on a transect. along: along the line but
 *  not on the transect (editor), a dashed ring. muted: context, grey. */
export type MapDrainVariant = "plain" | "numbered" | "along" | "muted";
export type MapDrain = {
  id: string;
  position: MapPosition;
  variant: MapDrainVariant;
  /** plain and numbered: the colour of its transect; null on no active transect. */
  color?: string | null;
  /** numbered only: 1-based walking order. */
  number?: number;
  /** plain only: an orange ring. */
  farFromStreet?: boolean;
  /** numbered only: the next drain to check, drawn larger with a thick ring. */
  next?: boolean;
};
/** The leg the next click would add, drawn at half opacity while the pointer moves. */
export type MapPreviewLine = { line: readonly Position[]; color: string };

export type MapTransect = {
  id: string;
  /** GeoJSON LineString coordinates, [longitude, latitude] each. */
  line: Position[];
  color: string;
  muted?: boolean;
};
export type MapImportChangeKind = "new" | "changed" | "unchanged" | "missing";
export type MapImportChange = {
  id: string;
  position: MapPosition;
  change: MapImportChangeKind;
  /** A moved drain (change "changed"): where it was. */
  previousPosition?: MapPosition;
};
export type MapFeatureKind = "drain" | "transect" | "importChange";
export type MapTarget = { kind: MapFeatureKind; id: string };
export type MapSymbol =
  | { kind: "line"; color: string }
  | { kind: "drain"; color: string | null; farFromStreet?: boolean }
  | { kind: "dashedRing"; color: string };
export type MapLegendItem = { label: string; symbol: MapSymbol };
