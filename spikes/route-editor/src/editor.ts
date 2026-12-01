import type { Position } from "geojson";
import type { Map as MapLibreMap } from "maplibre-gl";
import type { Routing } from "terra-draw-route-snap-mode";

export type Saved = { line: Position[]; waypoints: Position[] };
export type Current = Saved & { lines: number; finished: boolean };
export type EditorHandle = {
  current(): Current;
  undo(): string;
  restart(): void;
  /** Loads a saved route so drawing can go on; returns a note on how. */
  loadSaved(saved: Saved): string;
};
export type EditorProps = {
  map: MapLibreMap;
  routing: Routing;
  params: URLSearchParams;
  onHandle(handle: EditorHandle | null): void;
};

const SAVED_KEY = "route-editor-proof:saved";
export const readSaved = (): Saved | null => {
  const text = localStorage.getItem(SAVED_KEY);
  return text ? (JSON.parse(text) as Saved) : null;
};
export const writeSaved = (saved: Saved) => localStorage.setItem(SAVED_KEY, JSON.stringify(saved));
