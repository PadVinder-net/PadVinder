import type { StreetNetwork } from "@padvinder/contracts";
import type { Position } from "geojson";
import { useCallback, useMemo, useState } from "react";
import type { MapPosition } from "../map/map-types";
import { createRouteFinder, snapMetersAt } from "./route-network";
import {
  EMPTY_ROUTE,
  addPoint as addRoutePoint,
  fromSaved,
  fromWaypoints,
  lineOf,
  previewLeg,
  undo as undoRoute,
  type RouteLimit,
  type RouteState,
} from "./route-state";

export type RouteEditor = {
  /** `loading` until the street network is there; clicks do nothing until then. */
  status: "loading" | "ready";
  waypoints: Position[];
  line: Position[];
  canUndo: boolean;
  /** The transect limit the last click would have broken; cleared by an accepted click, undo or start over. */
  limit: RouteLimit | null;
  /** The leg a click at the pointer would add, to show before the click; null when there is none. */
  preview: Position[] | null;
  addPoint(click: MapPosition, metersPerPixel: number): void;
  /** Where the pointer is now (null when it left the map), for `preview`. */
  previewAt(pointer: MapPosition | null, metersPerPixel: number): void;
  undo(): void;
  startOver(): void;
};

export type RouteEditorInput = {
  network: StreetNetwork | undefined;
  /** A saved transect's waypoints and line, read once when the hook mounts. */
  saved?: { waypoints: Position[]; line: Position[] };
};

/** `route` is null while saved waypoints wait for the network to be routed again. */
type EditorState = { route: RouteState | null; limit: RouteLimit | null };

export function useRouteEditor({ network, saved }: RouteEditorInput): RouteEditor {
  const finder = useMemo(() => (network ? createRouteFinder(network) : null), [network]);
  const [state, setState] = useState<EditorState>(() => ({
    route: saved ? fromSaved(saved.waypoints, saved.line) : EMPTY_ROUTE,
    limit: null,
  }));
  const [pendingWaypoints] = useState(() => saved?.waypoints ?? []);
  const [preview, setPreview] = useState<Position[] | null>(null);

  // A saved line that does not split at its waypoints: route the waypoints again once the
  // network is there (setting state while rendering, as React allows for derived state).
  let current = state;
  if (current.route === null && finder) {
    current = {
      route: fromWaypoints(pendingWaypoints, finder, snapMetersAt(0)),
      limit: null,
    };
    setState(current);
  }

  const addPoint = useCallback(
    (click: MapPosition, metersPerPixel: number) => {
      if (!finder) return;
      setState((previous) => {
        if (!previous.route) return previous;
        const result = addRoutePoint(
          previous.route,
          [click.longitude, click.latitude],
          finder,
          snapMetersAt(metersPerPixel),
        );
        return { route: result.state, limit: result.refused };
      });
      setPreview(null);
    },
    [finder],
  );
  const previewAt = useCallback(
    (pointer: MapPosition | null, metersPerPixel: number) => {
      const route = state.route;
      const leg =
        pointer && finder && route
          ? previewLeg(
              route,
              [pointer.longitude, pointer.latitude],
              finder,
              snapMetersAt(metersPerPixel),
            )
          : null;
      setPreview((previous) => (sameLine(previous, leg) ? previous : leg));
    },
    [finder, state.route],
  );
  const undo = useCallback(() => {
    setState((previous) =>
      previous.route ? { route: undoRoute(previous.route), limit: null } : previous,
    );
    setPreview(null);
  }, []);
  const startOver = useCallback(() => {
    setState({ route: EMPTY_ROUTE, limit: null });
    setPreview(null);
  }, []);

  const route = current.route ?? EMPTY_ROUTE;
  const line = useMemo(() => lineOf(route), [route]);
  return {
    status: finder ? "ready" : "loading",
    waypoints: route.waypoints,
    line,
    canUndo: route.waypoints.length > 0,
    limit: current.limit,
    preview,
    addPoint,
    previewAt,
    undo,
    startOver,
  };
}

/** Whether two lines have the same coordinates, so a pointer that moves along one leg re-renders nothing. */
function sameLine(a: Position[] | null, b: Position[] | null): boolean {
  if (a === b) return true;
  if (!a || !b || a.length !== b.length) return false;
  return a.every((p, i) => p[0] === b[i]![0] && p[1] === b[i]![1]);
}
