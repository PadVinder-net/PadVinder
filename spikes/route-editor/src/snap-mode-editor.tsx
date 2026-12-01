import type { Position } from "geojson";
import { useEffect } from "react";
import { TerraDraw, TerraDrawModeUndoRedo, TerraDrawSessionUndoRedo } from "terra-draw";
import { TerraDrawMapLibreGLAdapter } from "terra-draw-maplibre-gl-adapter";
import { TerraDrawRouteSnapMode } from "terra-draw-route-snap-mode";
import type { Current, EditorProps } from "./editor.ts";
import { writeSaved } from "./editor.ts";

/**
 * The editor on Terra Draw's route snap mode, through its public API only: constructor options,
 * the `change` and `finish` events, getSnapshot, clear, undo and addFeatures.
 */
export function SnapModeEditor({ map, routing, params, onHandle }: EditorProps) {
  useEffect(() => {
    const undo = params.get("undo") ?? "none";
    const pointerDistance = params.get("pd");
    const draw = new TerraDraw({
      adapter: new TerraDrawMapLibreGLAdapter({ map }),
      modes: [
        new TerraDrawRouteSnapMode({
          routing,
          maxPoints: 1000,
          straightLineFallback: { canSnapBackToNetwork: true },
          ...(pointerDistance ? { pointerDistance: Number(pointerDistance) } : {}),
          ...(params.get("keys") === "off" ? { keyEvents: null } : {}),
        }),
      ],
      ...(undo === "none"
        ? {}
        : {
            undoRedo: {
              ...(undo !== "session" ? { modeLevel: new TerraDrawModeUndoRedo() } : {}),
              ...(undo !== "mode" ? { sessionLevel: new TerraDrawSessionUndoRedo() } : {}),
            },
          }),
    });
    draw.start();
    draw.setMode("routesnap");

    // The mode gives the route line, its preview line and its points the same properties, so they
    // are told apart by the order in which they are created.
    let activeLine: string | number | null = null;
    const previewLines = new Set<string | number>();
    let pointOrder: (string | number)[] = [];
    let lastWaypoints: Position[] = [];
    let finished = false;

    const read = (): Current => {
      const snapshot = draw.getSnapshot();
      const lines = snapshot.filter(
        (f) => f.geometry.type === "LineString" && !previewLines.has(f.id!),
      );
      const line = lines.find((f) => f.id === activeLine) ?? lines.at(-1);
      const points = snapshot.filter((f) => f.geometry.type === "Point");
      const waypoints = pointOrder
        .map((id) => points.find((f) => f.id === id))
        .filter((f) => f !== undefined)
        .map((f) => f.geometry.coordinates as Position);
      return {
        line: (line?.geometry.coordinates as Position[] | undefined) ?? [],
        waypoints,
        lines: lines.length,
        finished,
      };
    };

    draw.on("change", (ids, type) => {
      const snapshot = draw.getSnapshot();
      if (type === "create") {
        for (const id of ids) {
          const feature = snapshot.find((f) => f.id === id);
          if (feature?.geometry.type === "Point") pointOrder.push(id);
          if (feature?.geometry.type === "LineString") {
            if (activeLine === null) {
              activeLine = id;
              finished = false;
            } else previewLines.add(id);
          }
        }
      }
      if (type === "delete") {
        for (const id of ids) {
          previewLines.delete(id);
          if (id === activeLine) activeLine = null;
        }
        pointOrder = pointOrder.filter((id) => !ids.includes(id));
      }
      const { waypoints } = read();
      if (waypoints.length > 0) lastWaypoints = waypoints;
    });
    draw.on("finish", (id) => {
      const feature = draw.getSnapshot().find((f) => f.id === id);
      if (feature?.geometry.type === "LineString") {
        writeSaved({ line: feature.geometry.coordinates as Position[], waypoints: lastWaypoints });
      }
      if (id === activeLine) activeLine = null;
      finished = true;
    });

    onHandle({
      current: read,
      undo: () => {
        if (undo === "none") return "no undoRedo option set; the mode has no undo of its own";
        return `canUndo() ${draw.canUndo()}, undo() returned ${draw.undo()}`;
      },
      restart: () => {
        draw.clear();
        activeLine = null;
        previewLines.clear();
        pointOrder = [];
        finished = false;
      },
      loadSaved: (saved) => {
        const result = draw.addFeatures([
          {
            type: "Feature",
            properties: { mode: "routesnap", isDrawnRoute: true, routeId: 1 },
            geometry: { type: "LineString", coordinates: saved.line },
          },
        ]);
        // The loaded line is a finished line to the mode: the next click starts another one.
        activeLine = null;
        finished = true;
        return `addFeatures: ${JSON.stringify(result)}`;
      },
    });
    return () => {
      onHandle(null);
      draw.stop();
    };
  }, [map, routing, params, onHandle]);
  return null;
}
