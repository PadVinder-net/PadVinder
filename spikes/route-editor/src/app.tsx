import type { FeatureCollection, LineString, Position } from "geojson";
import type { Map as MapLibreMap } from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Layer, Map, Source } from "react-map-gl/maplibre";
import type { EditorHandle } from "./editor.ts";
import { readSaved } from "./editor.ts";
import { OwnEditor } from "./own-editor.tsx";
import type { Probes } from "./probes.ts";
import { graphOf, key, lineMeters, meters, pickProbes, shortestMeters } from "./probes.ts";
import type { Distance } from "./routing.ts";
import { buildRouting } from "./routing.ts";
import { SnapModeEditor } from "./snap-mode-editor.tsx";
import { randomPairs, timeRoutes } from "./timing.ts";

type Network = FeatureCollection<LineString>;
type Size = "S" | "M" | "L" | "XL";
const CENTER: Position = [6.218, 52.1445];
const S_HALF_SIZE = 350;

const load = async (size: Size, dense: boolean): Promise<Network> =>
  (await fetch(`/data/network-${size}${dense ? "-dense" : ""}.geojson`)).json();

function measure(network: Network, distance: Distance) {
  const { routing, graphMs, indexMs } = buildRouting(network, distance, false);
  const { routes, ...times } = timeRoutes(routing, randomPairs(network));
  return { graphMs, indexMs, ...times, routes };
}

async function timings(size: Size, dense: boolean) {
  const network = await load(size, dense);
  const haversine = measure(network, "haversine");
  const cheapRuler = measure(network, "cheapRuler");
  const differingRoutes = haversine.routes.filter((r, i) => r !== cheapRuler.routes[i]).length;
  const strip = ({ routes: _routes, ...rest }: typeof haversine) => rest;
  return {
    size,
    dense,
    features: network.features.length,
    uniqueCoordinates: new Set(network.features.flatMap((f) => f.geometry.coordinates.map(key))).size,
    haversine: strip(haversine),
    cheapRuler: strip(cheapRuler),
    differingRoutes,
  };
}
type Timings = Awaited<ReturnType<typeof timings>>;

export function App() {
  const params = useMemo(() => new URLSearchParams(location.search), []);
  const editor = params.get("editor") ?? "snap";
  const distance = (params.get("distance") ?? "haversine") as Distance;
  const [size, setSize] = useState<Size>((params.get("size") as Size | null) ?? "S");
  const [dense, setDense] = useState(params.get("dense") === "1");
  const [network, setNetwork] = useState<Network | null>(null);
  const [probes, setProbes] = useState<Probes | null>(null);
  const [map, setMap] = useState<MapLibreMap | null>(null);
  const [shown, setShown] = useState<Timings | null>(null);
  const handleRef = useRef<EditorHandle | null>(null);
  const [ready, setReady] = useState(false);
  const onHandle = useCallback((handle: EditorHandle | null) => {
    handleRef.current = handle;
    setReady(handle !== null);
  }, []);

  useEffect(() => {
    let stale = false;
    void load(size, dense).then((loaded) => !stale && setNetwork(loaded));
    return () => {
      stale = true;
    };
  }, [size, dense]);
  useEffect(() => {
    void Promise.all([load("S", false), load("S", true)]).then(([plain, denseS]) =>
      setProbes(pickProbes(plain, CENTER, S_HALF_SIZE, denseS)),
    );
  }, []);
  const routing = useMemo(
    () => (network ? buildRouting(network, distance).routing : null),
    [network, distance],
  );

  useEffect(() => {
    if (!map || !network || !probes || !ready) return;
    const graph = graphOf(network);
    const spike = {
      map,
      network,
      probes,
      /** Centers the map on the position and answers where to click, in page pixels. */
      clickAt(position: Position) {
        map.jumpTo({ center: position as [number, number] });
        const rect = map.getCanvas().getBoundingClientRect();
        const point = map.project(position as [number, number]);
        return { x: rect.left + point.x, y: rect.top + point.y };
      },
      current: () => handleRef.current!.current(),
      saved: readSaved,
      loadSaved: () => handleRef.current!.loadSaved(readSaved()!),
      setSize: timings,
      undoNote: "",
      terraDrawLayers: () =>
        map
          .getStyle()
          .layers.map((layer) => layer.id)
          .filter((id) => id.startsWith("td-")),
      util: {
        offNetwork: (line: Position[]) => line.filter((p) => !graph.positions.has(key(p))).length,
        shortestMeters: (a: Position, b: Position) => shortestMeters(graph, a, b),
        lineMeters,
        meters,
      },
    };
    (window as unknown as { spike: typeof spike }).spike = spike;
    return () => {
      delete (window as unknown as { spike?: typeof spike }).spike;
    };
  }, [map, network, probes, ready]);

  const Editor = editor === "own" ? OwnEditor : SnapModeEditor;
  return (
    <div style={{ position: "relative", height: "100%" }}>
      <Map
        initialViewState={{ longitude: CENTER[0]!, latitude: CENTER[1]!, zoom: Number(params.get("z") ?? 16) }}
        mapStyle="https://tiles.openfreemap.org/styles/liberty"
        onLoad={(event) => setMap(event.target)}
      >
        {network && (
          <Source id="network" type="geojson" data={network}>
            <Layer id="network" type="line" paint={{ "line-color": "#555555", "line-width": 1 }} />
          </Source>
        )}
        {map && routing && <Editor map={map} routing={routing} params={params} onHandle={onHandle} />}
      </Map>
      <div style={{ position: "absolute", top: 12, left: 12, width: 300, padding: 12, background: "white", borderRadius: 8, boxShadow: "0 1px 4px rgba(0,0,0,.3)", fontSize: 14 }}>
        <p style={{ margin: "0 0 8px" }}>
          Klik op de kaart om punten te zetten. De lijn volgt straten en paden. Waar geen weg is,
          trekt hij een rechte lijn.
        </p>
        <button type="button" onClick={() => console.info("undo:", handleRef.current?.undo())}>
          Ongedaan maken
        </button>{" "}
        <button type="button" onClick={() => handleRef.current?.restart()}>
          Opnieuw
        </button>
      </div>
      <div style={{ position: "absolute", bottom: 32, left: 12, padding: 8, background: "white", borderRadius: 8, fontSize: 12 }}>
        Spike only ({editor}):{" "}
        <select value={size} onChange={(event) => setSize(event.target.value as Size)}>
          {["S", "M", "L", "XL"].map((s) => (
            <option key={s}>{s}</option>
          ))}
        </select>{" "}
        <label>
          <input type="checkbox" checked={dense} onChange={(event) => setDense(event.target.checked)} /> dense
        </label>{" "}
        <button type="button" onClick={() => void timings(size, dense).then(setShown)}>
          Time
        </button>{" "}
        <button type="button" onClick={() => readSaved() && handleRef.current?.loadSaved(readSaved()!)}>
          Load saved
        </button>
        {shown && (
          <pre style={{ margin: "4px 0 0" }}>
            {JSON.stringify({ ...shown, haversine: undefined, ...shown.cheapRuler }, null, 1)}
          </pre>
        )}
      </div>
    </div>
  );
}
