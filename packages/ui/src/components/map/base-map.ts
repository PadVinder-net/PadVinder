// Plain TypeScript without imports or enums: scripts/make-map-fixture.ts runs this file with
// Node's type stripping.

/** [west, south, east, north] in degrees. */
export type MapBounds = [west: number, south: number, east: number, north: number];

/** The one place that names OpenFreeMap's style. */
export const OPENFREEMAP_STYLE_URL = "https://tiles.openfreemap.org/styles/liberty";

export const MAP_FIXTURE_URL_PREFIX = "/map-fixture/";
export const MAP_FIXTURE_STYLE_URL = "/map-fixture/style.json";

/** The one tile of the fixture: Houten, around the station. */
export const MAP_FIXTURE_TILE = { z: 14, x: 8427, y: 5409 };

/** The tile, inset by about 1e-5 degrees so MapLibre never asks for a neighbour tile. */
export const MAP_FIXTURE_BOUNDS: MapBounds = [5.16358, 52.02547, 5.18554, 52.03896];

export const MAP_FIXTURE_CENTER = { longitude: 5.17456, latitude: 52.03222 };

/** Dutch texts of MapLibre's own controls. */
export const MAP_LOCALE: Record<string, string> = {
  "Map.Title": "Kaart",
  "Marker.Title": "Punt op de kaart",
  "AttributionControl.ToggleAttribution": "Toon of verberg de bronnen",
  "AttributionControl.MapFeedback": "Meld een fout in de kaart",
  "NavigationControl.ZoomIn": "Zoom in",
  "NavigationControl.ZoomOut": "Zoom uit",
  "NavigationControl.ResetBearing": "Draai de kaart terug naar het noorden",
  "Popup.Close": "Sluit",
  "CooperativeGesturesHandler.WindowsHelpText": "Gebruik Ctrl en scroll om te zoomen",
  "CooperativeGesturesHandler.MacHelpText": "Gebruik ⌘ en scroll om te zoomen",
  "CooperativeGesturesHandler.MobileHelpText": "Gebruik twee vingers om de kaart te verschuiven",
};

/** Set by the apps' Vite config (`MAP_STYLE=fixture` in development and CI only). */
declare const __MAP_STYLE_URL__: string | undefined;

export function defaultMapStyleUrl(): string {
  return typeof __MAP_STYLE_URL__ === "string" ? __MAP_STYLE_URL__ : OPENFREEMAP_STYLE_URL;
}
