import type { RouteEditor, RouteEditorInput } from "@padvinder/ui/map";
import { useState } from "react";

type Position = RouteEditor["line"][number];
type RouteLimit = NonNullable<RouteEditor["limit"]>;

let nextRefusal: RouteLimit | null = null;

/** The next click the fake editor gets is refused for this limit, as the real one does at a limit. */
export function refuseNextClick(limit: RouteLimit): void {
  nextRefusal = limit;
}

/**
 * A stand-in for `useRouteEditor` in jsdom: no routing, every click is a point and the line runs
 * straight through the points, so a test decides the line with `setNextMapClick`. Ready once the
 * network is there; `saved` is read once, as the real hook does.
 */
export function useFakeRouteEditor({ network, saved }: RouteEditorInput): RouteEditor {
  const [state, setState] = useState<{
    waypoints: Position[];
    line: Position[];
    limit: RouteLimit | null;
  }>(() => ({ waypoints: saved?.waypoints ?? [], line: saved?.line ?? [], limit: null }));
  const [preview, setPreview] = useState<Position[] | null>(null);
  const ready = network !== undefined;
  return {
    status: ready ? "ready" : "loading",
    waypoints: state.waypoints,
    line: state.line,
    canUndo: state.waypoints.length > 0,
    limit: state.limit,
    preview,
    previewAt(pointer) {
      const last = state.waypoints.at(-1);
      setPreview(ready && pointer && last ? [last, [pointer.longitude, pointer.latitude]] : null);
    },
    addPoint(click) {
      if (!ready) return;
      const refused = nextRefusal;
      nextRefusal = null;
      setPreview(null);
      setState((previous) => {
        if (refused) return { ...previous, limit: refused };
        const point = [click.longitude, click.latitude];
        const waypoints = [...previous.waypoints, point];
        const line =
          waypoints.length < 2
            ? []
            : previous.line.length === 0
              ? waypoints
              : [...previous.line, point];
        return { waypoints, line, limit: null };
      });
    },
    undo() {
      setPreview(null);
      setState((previous) => {
        const waypoints = previous.waypoints.slice(0, -1);
        return {
          waypoints,
          line: waypoints.length < 2 ? [] : previous.line.slice(0, -1),
          limit: null,
        };
      });
    },
    startOver() {
      setPreview(null);
      setState({ waypoints: [], line: [], limit: null });
    },
  };
}
