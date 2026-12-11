import "maplibre-gl/dist/maplibre-gl.css";
import workerUrl from "maplibre-gl/dist/maplibre-gl-worker.mjs?url";
import type { Map as MapLibreMap } from "maplibre-gl";
import { useEffect, useRef, useState, type CSSProperties, type ReactNode, type Ref } from "react";
import {
  Map,
  NavigationControl,
  type MapLayerMouseEvent,
  type MapRef,
} from "react-map-gl/maplibre";
import { cn } from "../../lib/utils";
import { MAP_LOCALE, defaultMapStyleUrl } from "./base-map";
import { MapAttribution, useMapAttributions } from "./map-attribution";
import { MapControlPortal } from "./map-control-portal";
import { MAP_HIT_LAYER_IDS, MAP_TAP_BOX_PX, pickTapTarget, targetFromFeatures } from "./layers";
import { MapCompass } from "./map-compass";
import { MapLayers, installMapImages } from "./map-layers";
import { mapErrorOutcome } from "./map-error";
import { MapLegend } from "./map-legend";
import { confineLimits } from "./confine";
import type {
  MapBounds,
  MapCamera,
  MapDrain,
  MapImportChange,
  MapInitialView,
  MapLegendItem,
  MapLocation,
  MapPosition,
  MapPreviewLine,
  MapTarget,
  MapTransect,
} from "./map-types";
import { resolveStyleUrls } from "./resolve-style-urls";

/** The closest a map zooms in when it fits bounds. */
export const MAP_MAX_FIT_ZOOM = 17;

/** Meters per CSS pixel at `latitude`, for tiles of 512 pixels at `zoom`. */
export function metersPerPixelAt(latitude: number, zoom: number): number {
  return (40075016.686 * Math.cos((latitude * Math.PI) / 180)) / (512 * 2 ** zoom);
}

declare global {
  interface Window {
    padvinderMaps?: Record<string, MapLibreMap>;
  }
}

/** Under the Vite dev server only: lets an end-to-end test reach the map by its label.
 *  Returns what to call on unmount. */
function registerDevMap(label: string, map: MapLibreMap): () => void {
  if (!import.meta.env.DEV) return () => {};
  const maps = (window.padvinderMaps ??= {});
  maps[label] = map;
  return () => {
    if (maps[label] === map) delete maps[label];
  };
}

export type MapViewProps = {
  /** Defaults to defaultMapStyleUrl(). */
  styleUrl?: string;
  /** Where the map starts; later changes are ignored (refit through the ref). */
  view: MapInitialView;
  /** The label of the map region, for example "Kaart van de putten". */
  ariaLabel?: string;
  className?: string;
  /** The key, in the bottom right corner above the attribution. */
  legend?: readonly MapLegendItem[];
  /** A box in the top left corner, for example how to draw. */
  instructions?: ReactNode;
  drains?: readonly MapDrain[];
  transects?: readonly MapTransect[];
  importChanges?: readonly MapImportChange[];
  /** Accented, for example while the pointer is on its row in the table. */
  hovered?: MapTarget | null;
  /** Marked, for example the drain of /drains/{id}. */
  selected?: MapTarget | null;
  /** The pointer moved onto another target, or off all of them (null). Once per change. */
  onHover?: (target: MapTarget | null) => void;
  /** A click on a drain, transect or import change. Not called for empty map. */
  onSelect?: (target: MapTarget) => void;
  /** Every click on the map, with its position and the meters one CSS pixel covers there,
   *  whether or not it hit a feature. While set, the cursor is a crosshair (a pointer over a
   *  target when `onSelect` is set too). */
  onMapClick?: (position: MapPosition, metersPerPixel: number) => void;
  /** Small markers, for example the points of a transect being drawn. */
  waypoints?: readonly MapPosition[];
  /** Where the pointer is on the map, at most once a frame, with the meters one CSS pixel covers
   *  there; null when it leaves the map. For previewing what a click would do. */
  onMapPointerMove?: (position: MapPosition | null, metersPerPixel: number) => void;
  /** A line at half opacity, such as the leg the next click would add. Null draws nothing but
   *  keeps its layer, so a preview that comes and goes adds and removes no layers. */
  previewLine?: MapPreviewLine | null;
  /** For the app on a phone: two fingers turn the map, with a compass that turns it back; no
   *  zoom buttons; a tap chooses by a box of MAP_TAP_BOX_PX around the finger. */
  phone?: boolean;
  /** A click that hits no drain, transect or import change (by the tap box with `phone`). */
  onBackgroundClick?: () => void;
  /** Buttons in the bottom right corner, below the compass and above the attribution. */
  controls?: ReactNode;
  /** CSS pixels by which the bottom corners' controls are lifted, for example above a sheet. */
  bottomInset?: number;
  /** Where the person stands: a dot with the circle of its accuracy, under the drains. */
  location?: MapLocation | null;
  /** Keeps the view on this box: zoomed out at most to show it whole, never panned past it, and
   *  zoomed in at most to 10 meters across (`confineLimits`). */
  confineTo?: MapBounds;
  /** After the map loaded; the `ref` can move it from then on. */
  onLoad?(): void;
  /** Where the view came to rest after a move, to open there again later. */
  onMoveEnd?(camera: MapCamera): void;
  /** Extra react-map-gl children: a Popup, a Source, a control. */
  children?: ReactNode;
  ref?: Ref<MapRef>;
};

type MapState = "loading" | "idle" | "error";

const interactiveLayerIds: string[] = [...MAP_HIT_LAYER_IDS];

const sameTarget = (a: MapTarget | null, b: MapTarget | null) =>
  a === b || (a !== null && b !== null && a.kind === b.kind && a.id === b.id);

function initialViewState(view: MapInitialView) {
  if ("bounds" in view) {
    return {
      bounds: view.bounds,
      fitBoundsOptions: { padding: view.padding ?? 40, maxZoom: MAP_MAX_FIT_ZOOM },
    };
  }
  return {
    longitude: view.center.longitude,
    latitude: view.center.latitude,
    zoom: view.zoom,
    bearing: view.bearing ?? 0,
  };
}

/** With `phone`: what a tap chose, from the hit layers in a box around the finger. */
function tapTarget(event: MapLayerMouseEvent): MapTarget | null {
  const map = event.target;
  const layers = MAP_HIT_LAYER_IDS.filter((id) => map.getLayer(id));
  if (layers.length === 0) return null;
  const half = MAP_TAP_BOX_PX / 2;
  const { x, y } = event.point;
  const features = map.queryRenderedFeatures(
    [
      [x - half, y - half],
      [x + half, y + half],
    ],
    { layers },
  );
  return pickTapTarget(
    features.flatMap((feature) => {
      const id: unknown = feature.properties?.id;
      if (typeof id !== "string") return [];
      const geometry = feature.geometry;
      const pixel =
        geometry.type === "Point"
          ? map.project(geometry.coordinates as [number, number])
          : undefined;
      return [{ layerId: feature.layer.id, id, pixel }];
    }),
    { x, y },
  );
}

/** The base map with the drains, transects and import changes, Dutch controls and the
 *  attribution. `data-map-state` tells tests when it is drawn, layers included. */
export function MapView({
  styleUrl = defaultMapStyleUrl(),
  view,
  ariaLabel,
  className,
  legend,
  instructions,
  drains,
  transects,
  importChanges,
  hovered,
  selected,
  onHover,
  onSelect,
  onMapClick,
  waypoints,
  onMapPointerMove,
  previewLine,
  phone = false,
  onBackgroundClick,
  controls,
  bottomInset,
  location,
  confineTo,
  onLoad,
  onMoveEnd,
  children,
  ref,
}: MapViewProps) {
  const [state, setState] = useState<MapState>("loading");
  const [styleFailed, setStyleFailed] = useState(false);
  // Set when the fetched style arrives (`transformStyle`); only an error before it is fatal.
  const styleArrived = useRef(false);
  // The layers mount after `load`; until then an `idle` would announce a map without them.
  const [map, setMap] = useState<MapLibreMap | null>(null);
  const layersMounted = useRef(false);
  useEffect(() => {
    if (!map) return;
    layersMounted.current = true;
    // A frame after the layers were added, so `idle` follows even when there are none.
    map.triggerRepaint();
  }, [map]);
  useEffect(() => (map ? registerDevMap(ariaLabel ?? "map", map) : undefined), [map, ariaLabel]);

  // The latest pointer position, reported once per animation frame.
  const pendingPointer = useRef<{ position: MapPosition | null; metersPerPixel: number } | null>(
    null,
  );
  const pointerFrame = useRef<number | null>(null);
  const onPointerMove = useRef(onMapPointerMove);
  onPointerMove.current = onMapPointerMove;
  const reportPointer = (position: MapPosition | null, metersPerPixel: number) => {
    if (!onPointerMove.current) return;
    pendingPointer.current = { position, metersPerPixel };
    if (pointerFrame.current !== null) return;
    pointerFrame.current = requestAnimationFrame(() => {
      pointerFrame.current = null;
      const pending = pendingPointer.current;
      pendingPointer.current = null;
      if (pending) onPointerMove.current?.(pending.position, pending.metersPerPixel);
    });
  };
  useEffect(
    () => () => {
      if (pointerFrame.current !== null) cancelAnimationFrame(pointerFrame.current);
    },
    [],
  );

  const lastHover = useRef<MapTarget | null>(null);
  const [overTarget, setOverTarget] = useState(false);
  const reportHover = (target: MapTarget | null) => {
    if (sameTarget(lastHover.current, target)) return;
    lastHover.current = target;
    setOverTarget(target !== null);
    onHover?.(target);
  };
  const cursor =
    overTarget && (onSelect || !onMapClick) ? "pointer" : onMapClick ? "crosshair" : undefined;
  // The map reads its start once; later changes of `view` are ignored.
  const [start] = useState(() => initialViewState(view));
  const [size, setSize] = useState<{ width: number; height: number } | null>(null);
  const measure = (target: MapLibreMap) => {
    const container = target.getContainer();
    setSize({ width: container.clientWidth, height: container.clientHeight });
  };
  const attributions = useMapAttributions(map);
  const limits = confineTo && size ? confineLimits(confineTo, size.width, size.height) : undefined;

  return (
    <div
      role="region"
      aria-label={ariaLabel}
      data-map-state={state}
      className={cn(
        "relative h-full w-full overflow-hidden",
        bottomInset !== undefined &&
          // Important: MapLibre's own CSS is outside Tailwind's layers, so it would win otherwise.
          "[&_.maplibregl-ctrl-bottom-left]:bottom-(--map-bottom-inset)! [&_.maplibregl-ctrl-bottom-right]:bottom-(--map-bottom-inset)!",
        className,
      )}
      style={
        bottomInset !== undefined
          ? ({ "--map-bottom-inset": `${bottomInset}px` } as CSSProperties)
          : undefined
      }
    >
      <Map
        ref={ref}
        mapStyle={styleUrl}
        transformStyle={(_, next) => {
          styleArrived.current = true;
          return resolveStyleUrls(next, styleUrl, window.location.href);
        }}
        workerUrl={workerUrl}
        initialViewState={start}
        maxBounds={limits?.maxBounds}
        maxZoom={limits?.maxZoom}
        attributionControl={false}
        locale={MAP_LOCALE}
        fadeDuration={0}
        dragRotate={false}
        touchPitch={false}
        maxPitch={0}
        style={{ width: "100%", height: "100%" }}
        interactiveLayerIds={interactiveLayerIds}
        cursor={cursor}
        onMouseMove={(event: MapLayerMouseEvent) => {
          reportHover(targetFromFeatures(event.features));
          const { lng, lat } = event.lngLat;
          reportPointer(
            { longitude: lng, latitude: lat },
            metersPerPixelAt(lat, event.target.getZoom()),
          );
        }}
        onMouseOut={() => {
          reportHover(null);
          reportPointer(null, 0);
        }}
        onClick={(event: MapLayerMouseEvent) => {
          const target = phone ? tapTarget(event) : targetFromFeatures(event.features);
          if (target) onSelect?.(target);
          else onBackgroundClick?.();
          const { lng, lat } = event.lngLat;
          onMapClick?.(
            { longitude: lng, latitude: lat },
            metersPerPixelAt(lat, event.target.getZoom()),
          );
        }}
        onLoad={(event) => {
          // Without `phone` no compass turns the map back, so no rotation by pinch either. Never by
          // Shift+arrow: the phone has no keys, and the portal no compass.
          if (!phone) event.target.touchZoomRotate.disableRotation();
          event.target.keyboard.disableRotation();
          installMapImages(event.target);
          if (confineTo) measure(event.target);
          setMap(event.target);
          onLoad?.();
        }}
        onMoveEnd={(event) => {
          const { lng, lat } = event.target.getCenter();
          onMoveEnd?.({
            center: { longitude: lng, latitude: lat },
            zoom: event.target.getZoom(),
            bearing: event.target.getBearing(),
          });
        }}
        onResize={(event) => {
          if (confineTo) measure(event.target);
        }}
        onIdle={() => {
          if (!layersMounted.current) return;
          setState((current) => (current === "error" ? current : "idle"));
        }}
        onError={() => {
          const outcome = mapErrorOutcome({ styleArrived: styleArrived.current });
          setState(outcome.state);
          if (outcome.showMessage) setStyleFailed(true);
        }}
      >
        {map && (
          <MapLayers
            drains={drains}
            transects={transects}
            importChanges={importChanges}
            waypoints={waypoints}
            previewLine={previewLine}
            location={location}
            hovered={hovered}
            selected={selected}
          />
        )}
        {/* First, so the other bottom right controls stack above it. MapLibre's class gives it
            the look of MapLibre's own attribution. */}
        <MapControlPortal position="bottom-right" className="maplibregl-ctrl-attrib">
          <MapAttribution attributions={attributions} />
        </MapControlPortal>
        {(phone || controls) && (
          <MapControlPortal position="bottom-right">
            <div className="flex flex-col items-end gap-2">
              {phone && map && <MapCompass map={map} />}
              {controls}
            </div>
          </MapControlPortal>
        )}
        {!phone && <NavigationControl position="top-right" showCompass={false} />}
        {legend && legend.length > 0 && (
          <MapControlPortal position="bottom-right">
            <MapLegend items={legend} />
          </MapControlPortal>
        )}
        {instructions && (
          <MapControlPortal position="top-left">
            <div className="max-w-80 rounded-md bg-white/95 px-3 py-2 text-sm shadow">
              {instructions}
            </div>
          </MapControlPortal>
        )}
        {children}
      </Map>
      {styleFailed && (
        <div className="absolute inset-0 flex items-center justify-center bg-muted p-4 text-center text-muted-foreground">
          De kaart kan nu niet laden. Probeer het later opnieuw.
        </div>
      )}
    </div>
  );
}
