import type { Map as MapLibreMap } from "maplibre-gl";
import { useEffect, useMemo } from "react";
import { Layer, Source, useMap } from "react-map-gl/maplibre";
import { MAP_IMAGE_COLORS, MAP_IMAGE_IDS, dashedRingImage } from "./dashed-ring";
import {
  drainFeatures,
  importChangeFeatures,
  importMoveFeatures,
  previewLineFeatures,
  transectFeatures,
  waypointFeatures,
} from "./features";
import {
  MAP_SOURCE_IDS,
  drainLayers,
  importLayers,
  previewLineLayers,
  locationLayers,
  sortMapLayers,
  transectLayers,
  waypointLayers,
} from "./layers";
import { locationFeatures } from "./location";
import type {
  MapDrain,
  MapImportChange,
  MapLocation,
  MapPosition,
  MapPreviewLine,
  MapTarget,
  MapTransect,
} from "./map-types";

type ImageId = (typeof MAP_IMAGE_IDS)[keyof typeof MAP_IMAGE_IDS];
const imageIds: readonly string[] = Object.values(MAP_IMAGE_IDS);
const isImageId = (id: string): id is ImageId => imageIds.includes(id);

/** Adds the dashed ring image `id` unless the map has it. Ignores IDs that are not ours. */
export function addMapImage(map: MapLibreMap, id: string): void {
  if (!isImageId(id) || map.hasImage(id)) return;
  const image = dashedRingImage({
    color: MAP_IMAGE_COLORS[id],
    radius: 7,
    width: 2,
    dashes: 8,
    pixelRatio: 2,
  });
  map.addImage(id, image, { pixelRatio: 2 });
}

/** Adds all ring images now, and again whenever the style asks for one it lacks. */
export function installMapImages(map: MapLibreMap): void {
  for (const id of imageIds) addMapImage(map, id);
  map.on("styleimagemissing", (event: { id: string }) => addMapImage(map, event.id));
}

export type MapLayersProps = {
  drains?: readonly MapDrain[];
  transects?: readonly MapTransect[];
  importChanges?: readonly MapImportChange[];
  waypoints?: readonly MapPosition[];
  /** Undefined: no preview layer. Null: the layer stays, empty, so a pointer that comes and goes
   *  does not add and remove layers. */
  previewLine?: MapPreviewLine | null;
  location?: MapLocation | null;
  hovered?: MapTarget | null;
  selected?: MapTarget | null;
};

/** The sources (and feature-state targets) of one target. */
function stateTargets(target: MapTarget): { source: string; id: string }[] {
  switch (target.kind) {
    case "drain":
      return [{ source: MAP_SOURCE_IDS.drains, id: target.id }];
    case "transect":
      return [{ source: MAP_SOURCE_IDS.transects, id: target.id }];
    case "importChange":
      return [
        { source: MAP_SOURCE_IDS.importChanges, id: target.id },
        { source: MAP_SOURCE_IDS.importMoves, id: target.id },
      ];
  }
}

/** Sets `{ [key]: true }` on the target while it is given, and clears it after. */
function useFeatureStateFlag(
  map: MapLibreMap | undefined,
  target: MapTarget | null | undefined,
  key: "hover" | "selected",
  sourcesKey: string,
) {
  const kind = target?.kind;
  const id = target?.id;
  useEffect(() => {
    if (!map || !kind || id === undefined) return;
    const targets = stateTargets({ kind, id }).filter((t) => map.getSource(t.source));
    for (const t of targets) map.setFeatureState(t, { [key]: true });
    return () => {
      for (const t of targets) {
        if (map.getSource(t.source)) map.removeFeatureState(t, key);
      }
    };
  }, [map, kind, id, key, sourcesKey]);
}

/** The drains, transects, import changes and the person's location as GeoJSON sources with their
 *  layers. Mount it only after the map's `load`, so the sources exist before the layers that use
 *  them. */
export function MapLayers({
  drains,
  transects,
  importChanges,
  waypoints,
  previewLine,
  location,
  hovered,
  selected,
}: MapLayersProps) {
  const map = useMap().current?.getMap();
  const hasDrains = (drains?.length ?? 0) > 0;
  const hasTransects = (transects?.length ?? 0) > 0;
  const hasImport = (importChanges?.length ?? 0) > 0;
  const hasWaypoints = (waypoints?.length ?? 0) > 0;
  const hasPreview = previewLine !== undefined;

  const drainData = useMemo(() => drainFeatures(drains ?? []), [drains]);
  const transectData = useMemo(() => transectFeatures(transects ?? []), [transects]);
  const importData = useMemo(() => importChangeFeatures(importChanges ?? []), [importChanges]);
  const waypointData = useMemo(() => waypointFeatures(waypoints ?? []), [waypoints]);
  const previewData = useMemo(() => previewLineFeatures(previewLine ?? null), [previewLine]);
  const moveData = useMemo(() => importMoveFeatures(importChanges ?? []), [importChanges]);
  const longitude = location?.position.longitude;
  const latitude = location?.position.latitude;
  const accuracyM = location?.accuracyM;
  const locationData = useMemo(() => {
    if (longitude === undefined || latitude === undefined || accuracyM === undefined) return null;
    const { accuracy, dot } = locationFeatures({ position: { longitude, latitude }, accuracyM });
    return {
      type: "FeatureCollection" as const,
      features: [...accuracy.features, ...dot.features],
    };
  }, [longitude, latitude, accuracyM]);
  const hasLocation = locationData !== null;

  // Top to bottom: each layer goes below the one rendered before it, so the order on the map
  // is that of MAP_LAYER_IDS whichever kinds are present and whenever one comes or goes.
  const layers = useMemo(
    () =>
      sortMapLayers([
        ...(hasTransects ? transectLayers() : []),
        ...(hasPreview ? previewLineLayers() : []),
        ...(hasWaypoints ? waypointLayers() : []),
        ...(hasLocation ? locationLayers() : []),
        ...(hasDrains ? drainLayers() : []),
        ...(hasImport ? importLayers() : []),
      ]).reverse(),
    [hasTransects, hasPreview, hasWaypoints, hasLocation, hasDrains, hasImport],
  );

  const sourcesKey = `${hasTransects}-${hasDrains}-${hasImport}-${hasWaypoints}`;
  useFeatureStateFlag(map, hovered, "hover", sourcesKey);
  useFeatureStateFlag(map, selected, "selected", sourcesKey);

  return (
    <>
      {hasTransects && (
        <Source id={MAP_SOURCE_IDS.transects} type="geojson" data={transectData} promoteId="id" />
      )}
      {hasPreview && (
        <Source id={MAP_SOURCE_IDS.previewLine} type="geojson" data={previewData} promoteId="id" />
      )}
      {hasWaypoints && (
        <Source id={MAP_SOURCE_IDS.waypoints} type="geojson" data={waypointData} promoteId="id" />
      )}
      {locationData && <Source id={MAP_SOURCE_IDS.location} type="geojson" data={locationData} />}
      {hasDrains && (
        <Source id={MAP_SOURCE_IDS.drains} type="geojson" data={drainData} promoteId="id" />
      )}
      {hasImport && (
        <>
          <Source
            id={MAP_SOURCE_IDS.importChanges}
            type="geojson"
            data={importData}
            promoteId="id"
          />
          <Source id={MAP_SOURCE_IDS.importMoves} type="geojson" data={moveData} promoteId="id" />
        </>
      )}
      {layers.map((layer, index) => (
        <Layer key={layer.id} {...layer} beforeId={layers[index - 1]?.id} />
      ))}
    </>
  );
}
