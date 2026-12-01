import "maplibre-gl/dist/maplibre-gl.css";
import workerUrl from "maplibre-gl/dist/maplibre-gl-worker.mjs?url";
import { useRef, useState, type ReactNode, type Ref } from "react";
import { AttributionControl, Map, NavigationControl, type MapRef } from "react-map-gl/maplibre";
import { cn } from "../../lib/utils";
import { MAP_LOCALE, defaultMapStyleUrl } from "./base-map";
import { MapControlPortal } from "./map-control-portal";
import { MapLegend } from "./map-legend";
import type { MapInitialView, MapLegendItem } from "./map-types";
import { resolveStyleUrls } from "./resolve-style-urls";

/** The closest a map zooms in when it fits bounds. */
export const MAP_MAX_FIT_ZOOM = 17;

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
  /** Extra react-map-gl children: a Popup, a Source, a control. */
  children?: ReactNode;
  ref?: Ref<MapRef>;
};

type MapState = "loading" | "idle" | "error";

function initialViewState(view: MapInitialView) {
  if ("bounds" in view) {
    return {
      bounds: view.bounds,
      fitBoundsOptions: { padding: view.padding ?? 40, maxZoom: MAP_MAX_FIT_ZOOM },
    };
  }
  return { longitude: view.center.longitude, latitude: view.center.latitude, zoom: view.zoom };
}

/** The base map, with Dutch controls and the attribution. `data-map-state` tells tests when it is drawn. */
export function MapView({
  styleUrl = defaultMapStyleUrl(),
  view,
  ariaLabel,
  className,
  legend,
  instructions,
  children,
  ref,
}: MapViewProps) {
  const [state, setState] = useState<MapState>("loading");
  const [styleFailed, setStyleFailed] = useState(false);
  const loaded = useRef(false);
  // The map reads its start once; later changes of `view` are ignored.
  const [start] = useState(() => initialViewState(view));

  return (
    <div
      role="region"
      aria-label={ariaLabel}
      data-map-state={state}
      className={cn("relative h-full w-full overflow-hidden", className)}
    >
      <Map
        ref={ref}
        mapStyle={styleUrl}
        transformStyle={(_, next) => resolveStyleUrls(next, styleUrl, window.location.href)}
        workerUrl={workerUrl}
        initialViewState={start}
        attributionControl={false}
        locale={MAP_LOCALE}
        fadeDuration={0}
        dragRotate={false}
        touchPitch={false}
        maxPitch={0}
        style={{ width: "100%", height: "100%" }}
        onLoad={() => {
          loaded.current = true;
        }}
        onIdle={() => setState((current) => (current === "error" ? current : "idle"))}
        onError={() => {
          setState("error");
          if (!loaded.current) setStyleFailed(true);
        }}
      >
        <AttributionControl position="bottom-right" compact={false} />
        <NavigationControl position="top-right" showCompass={false} />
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
