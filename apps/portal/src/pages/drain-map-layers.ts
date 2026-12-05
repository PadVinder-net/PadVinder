import type { DrainMapPoint, TransectMapItem } from "@padvinder/contracts";
import { transectLegendLabel } from "@padvinder/ui";
import type { MapDrain, MapLegendItem, MapTransect } from "@padvinder/ui/map";

const legendTail: MapLegendItem[] = [
  { label: "niet in een traject", symbol: { kind: "drain", color: null } },
  { label: "ver van een straat", symbol: { kind: "drain", color: null, farFromStreet: true } },
];

/**
 * The map of Putten and of a drain's page: the drains in their transect's color and the given
 * transect lines, with a legend naming each line with its length.
 */
export function drainMapLayers(
  points: DrainMapPoint[],
  transects: TransectMapItem[],
): { drains: MapDrain[]; transects: MapTransect[]; legend: MapLegendItem[] } {
  return {
    drains: points.map((point) => ({
      id: point.id,
      position: { longitude: point.longitude, latitude: point.latitude },
      variant: "plain",
      color: point.transectColor,
      farFromStreet: point.farFromStreet,
    })),
    transects: transects.map((transect) => ({
      id: transect.id,
      line: transect.line.coordinates,
      color: transect.color,
    })),
    legend: [
      ...transects.map((transect) => ({
        label: transectLegendLabel(transect.name, transect.lengthM),
        symbol: { kind: "line" as const, color: transect.color },
      })),
      ...legendTail,
    ],
  };
}
