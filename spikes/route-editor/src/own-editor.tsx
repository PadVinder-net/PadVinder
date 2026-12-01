import type { Position } from "geojson";
import type { MapMouseEvent } from "maplibre-gl";
import { useEffect, useRef, useState } from "react";
import { Layer, Source } from "react-map-gl/maplibre";
import type { EditorProps } from "./editor.ts";
import { writeSaved } from "./editor.ts";
import type { RouteState } from "./route-editor-state.ts";
import { addPoint, fromWaypoints, lineOf, restart, undo } from "./route-editor-state.ts";

const line = (coordinates: Position[]) => ({
  type: "Feature" as const,
  properties: {},
  geometry: { type: "LineString" as const, coordinates: coordinates.length > 1 ? coordinates : [] },
});

/**
 * Our own click handling on the snap mode's exported Routing: no Terra Draw. The route is a list
 * of waypoints and one leg between each two, drawn as plain MapLibre layers.
 */
export function OwnEditor({ map, routing, params, onHandle }: EditorProps) {
  const [state, setState] = useState<RouteState>(restart);
  const [preview, setPreview] = useState<Position[]>([]);
  const stateRef = useRef(state);

  useEffect(() => {
    const snapPixels = Number(params.get("snapPx") ?? 15);
    // The snap distance is a distance on the screen, turned into meters at the current zoom.
    const snapMeters = () => {
      const center = map.getCenter();
      const metersPerPixel =
        (40_075_016.686 * Math.cos((center.lat * Math.PI) / 180)) / (512 * 2 ** map.getZoom());
      // Never under the spacing of the dense network (10 m), or a click on a street misses it
      // when zoomed in far.
      return Math.max(snapPixels * metersPerPixel, 10);
    };
    const set = (next: RouteState) => {
      stateRef.current = next;
      setState(next);
      setPreview([]);
      writeSaved({ line: lineOf(next), waypoints: next.waypoints });
    };
    const onClick = (event: MapMouseEvent) =>
      set(addPoint(stateRef.current, event.lngLat.toArray(), routing, snapMeters()));
    const onMove = (event: MapMouseEvent) => {
      const current = stateRef.current;
      if (current.waypoints.length === 0) return;
      const next = addPoint(current, event.lngLat.toArray(), routing, snapMeters());
      setPreview(next.legs.length > current.legs.length ? next.legs.at(-1)!.coordinates : []);
    };
    map.on("click", onClick);
    map.on("mousemove", onMove);
    map.getCanvas().style.cursor = "crosshair";
    onHandle({
      current: () => ({
        line: lineOf(stateRef.current),
        waypoints: stateRef.current.waypoints,
        lines: stateRef.current.waypoints.length > 0 ? 1 : 0,
        finished: false,
      }),
      undo: () => {
        set(undo(stateRef.current));
        return "own state";
      },
      restart: () => set(restart()),
      loadSaved: (saved) => {
        set(fromWaypoints(saved.waypoints, routing, snapMeters()));
        return "fromWaypoints(saved.waypoints)";
      },
    });
    return () => {
      onHandle(null);
      map.off("click", onClick);
      map.off("mousemove", onMove);
    };
  }, [map, routing, params, onHandle]);

  return (
    <>
      <Source id="own-preview" type="geojson" data={line(preview)}>
        <Layer id="own-preview" type="line" paint={{ "line-color": "#c8102e", "line-width": 3, "line-opacity": 0.4 }} />
      </Source>
      <Source id="own-line" type="geojson" data={line(lineOf(state))}>
        <Layer id="own-line" type="line" paint={{ "line-color": "#c8102e", "line-width": 4 }} />
      </Source>
      <Source
        id="own-waypoints"
        type="geojson"
        data={{ type: "Feature", properties: {}, geometry: { type: "MultiPoint", coordinates: state.waypoints } }}
      >
        <Layer
          id="own-waypoints"
          type="circle"
          paint={{ "circle-radius": 5, "circle-color": "#ffffff", "circle-stroke-color": "#c8102e", "circle-stroke-width": 2 }}
        />
      </Source>
    </>
  );
}
