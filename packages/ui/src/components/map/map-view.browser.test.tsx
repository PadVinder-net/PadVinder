import type { FeatureCollection, Point } from "geojson";
import type { GeoJSONSource, StyleSpecification } from "maplibre-gl";
import { createRef } from "react";
import type { MapRef } from "react-map-gl/maplibre";
import { expect, test, vi } from "vitest";
import { userEvent } from "vitest/browser";
import { render } from "vitest-browser-react";
import { MAP_FIXTURE_CENTER, defaultMapStyleUrl } from "./base-map";
import { MAP_LAYER_IDS, MAP_SOURCE_IDS } from "./layers";
import type { MapDrain, MapPosition, MapTarget, MapTransect } from "./map-types";
import { MapView, metersPerPixelAt, type MapViewProps } from "./map-view";
import { confineLimits } from "./confine";
import { pulseDrain } from "./pulse";
import { resolveStyleUrls } from "./resolve-style-urls";

// Runs in a real browser with WebGL (pnpm test:visual), never in jsdom.

async function renderIdleMap(ariaLabel?: string) {
  const screen = await render(
    <div style={{ width: 600, height: 400 }}>
      <MapView ariaLabel={ariaLabel} view={{ center: MAP_FIXTURE_CENTER, zoom: 16 }} />
    </div>,
  );
  await expect
    .poll(
      () => screen.container.querySelector("[data-map-state]")?.getAttribute("data-map-state"),
      {
        timeout: 90_000,
      },
    )
    .toBe("idle");
  return screen;
}

test("a map whose style does not load says so", async () => {
  const screen = await render(
    <div style={{ width: 600, height: 400 }}>
      <MapView
        styleUrl="/map-fixture/missing-style.json"
        view={{ center: MAP_FIXTURE_CENTER, zoom: 16 }}
      />
    </div>,
  );
  await expect
    .element(screen.getByText("De kaart kan nu niet laden. Probeer het later opnieuw."))
    .toBeVisible();
  expect(screen.container.querySelector("[data-map-state]")?.getAttribute("data-map-state")).toBe(
    "error",
  );
});

/**
 * The fixture style as a blob, with absolute URLs and tiles the fixture answers with 400 (a
 * malformed escape). MapLibre ignores a 404 tile, so a missing path would not fail.
 */
async function styleWithFailingTiles(): Promise<string> {
  const base = new URL(defaultMapStyleUrl(), window.location.href);
  const fetched = (await (await fetch(base)).json()) as StyleSpecification;
  const style = resolveStyleUrls(fetched, base.href, window.location.href);
  for (const source of Object.values(style.sources)) {
    if ("tiles" in source && source.tiles) {
      source.tiles = [`${new URL(".", base).href}%ZZ/{z}/{x}/{y}.pbf`];
    }
  }
  return URL.createObjectURL(new Blob([JSON.stringify(style)], { type: "application/json" }));
}

test("a map whose tiles fail is in error without the message, because the style loaded", async () => {
  const styleUrl = await styleWithFailingTiles();
  const screen = await render(
    <div style={{ width: 600, height: 400 }}>
      <MapView styleUrl={styleUrl} view={{ center: MAP_FIXTURE_CENTER, zoom: 16 }} />
    </div>,
  );
  await expect
    .poll(
      () => screen.container.querySelector("[data-map-state]")?.getAttribute("data-map-state"),
      { timeout: 90_000 },
    )
    .toBe("error");
  expect(screen.container.querySelector("canvas")).not.toBeNull();
  // Give a wrongly shown message time to appear.
  await new Promise((resolve) => setTimeout(resolve, 500));
  expect(
    screen.container.textContent?.includes(
      "De kaart kan nu niet laden. Probeer het later opnieuw.",
    ),
  ).toBe(false);
  URL.revokeObjectURL(styleUrl);
});

test("the visual tests get the fixture style by default", () => {
  expect(defaultMapStyleUrl()).toBe("/map-fixture/style.json");
});

test("credits the sources as text, with OpenStreetMap's copyright link one tap away", async () => {
  const screen = await renderIdleMap();
  const credit = screen.getByRole("button", { name: /Data from OpenStreetMap/ });
  await expect.element(credit).toBeVisible();
  expect(screen.container.querySelector(".maplibregl-ctrl-attrib a")).toBeNull();
  await credit.click();
  const link = document.querySelector<HTMLAnchorElement>(
    '[role="dialog"] a[href="https://www.openstreetmap.org/copyright"]',
  );
  expect(link).not.toBeNull();
  await expect.element(link!).toBeVisible();
});

test("the map region and the canvas are labelled in Dutch", async () => {
  const screen = await renderIdleMap("Kaart van de putten");
  await expect.element(screen.getByRole("region", { name: "Kaart van de putten" })).toBeVisible();
  expect(screen.container.querySelector("canvas")?.getAttribute("aria-label")).toBe("Kaart");
});

// One transect through the centre, a drain on it (d1) and one below it (d2).
const { longitude, latitude } = MAP_FIXTURE_CENTER;
const testTransects: MapTransect[] = [
  {
    id: "t1",
    color: "#1e88e5",
    line: [
      [longitude - 0.002, latitude],
      [longitude + 0.002, latitude],
    ],
  },
];
const testDrains: MapDrain[] = [
  { id: "d1", position: { longitude, latitude }, variant: "plain", color: "#1e88e5" },
  {
    id: "d2",
    position: { longitude, latitude: latitude - 0.0004 },
    variant: "plain",
    color: null,
  },
];

async function renderLayerMap(props: Partial<MapViewProps> = {}) {
  const ref = createRef<MapRef>();
  const view = { center: MAP_FIXTURE_CENTER, zoom: 16 };
  const content = (extra: Partial<MapViewProps>) => (
    <div style={{ width: 600, height: 400 }}>
      <MapView
        ref={ref}
        view={view}
        drains={testDrains}
        transects={testTransects}
        {...props}
        {...extra}
      />
    </div>
  );
  const screen = await render(content({}));
  await expect
    .poll(
      () => screen.container.querySelector("[data-map-state]")?.getAttribute("data-map-state"),
      {
        timeout: 90_000,
      },
    )
    .toBe("idle");
  const map = ref.current!.getMap();
  const canvas = screen.container.querySelector("canvas")!;
  const pixel = (p: MapPosition) => {
    const point = map.project([p.longitude, p.latitude]);
    return { x: Math.round(point.x), y: Math.round(point.y) };
  };
  const rerender = (extra: Partial<MapViewProps>) => screen.rerender(content(extra));
  return { screen, map, canvas, pixel, rerender };
}

const drain = (id: string): MapTarget => ({ kind: "drain", id });

test("the layers are on the map in the order of MAP_LAYER_IDS, also when a kind comes later", async () => {
  const { map, rerender } = await renderLayerMap({ drains: undefined });
  const ours = () =>
    map
      .getStyle()
      .layers.map((layer) => layer.id)
      .filter((id) => id.startsWith("padvinder-"));
  expect(ours()).toEqual([
    MAP_LAYER_IDS.transectsCasing,
    MAP_LAYER_IDS.transectsLine,
    MAP_LAYER_IDS.transectsHit,
  ]);
  await rerender({ drains: testDrains });
  await expect
    .poll(ours)
    .toEqual([
      MAP_LAYER_IDS.transectsCasing,
      MAP_LAYER_IDS.transectsLine,
      MAP_LAYER_IDS.drainsCircle,
      MAP_LAYER_IDS.drainsRing,
      MAP_LAYER_IDS.drainsLabel,
      MAP_LAYER_IDS.transectsHit,
      MAP_LAYER_IDS.drainsHit,
    ]);
  await rerender({ drains: testDrains, transects: undefined });
  await expect
    .poll(ours)
    .toEqual([
      MAP_LAYER_IDS.drainsCircle,
      MAP_LAYER_IDS.drainsRing,
      MAP_LAYER_IDS.drainsLabel,
      MAP_LAYER_IDS.drainsHit,
    ]);
});

test("Shift and an arrow key do not rotate the map", async () => {
  const { map, canvas } = await renderLayerMap();
  canvas.focus();
  await userEvent.keyboard("{Shift>}{ArrowRight}{ArrowRight}{/Shift}");
  // The keyboard's ease lasts 300 ms.
  await new Promise((resolve) => setTimeout(resolve, 600));
  expect(map.getBearing()).toBe(0);
});

test("hovering a drain reports it once, and leaving it reports null once", async () => {
  const onHover = vi.fn();
  const { canvas, pixel } = await renderLayerMap({ onHover });
  const d2 = pixel(testDrains[1]!.position);
  await userEvent.hover(canvas, { position: d2 });
  await expect.poll(() => onHover.mock.calls.length).toBe(1);
  await userEvent.hover(canvas, { position: { x: d2.x + 1, y: d2.y } });
  await userEvent.hover(canvas, { position: { x: d2.x + 1, y: d2.y + 1 } });
  expect(onHover.mock.calls).toEqual([[drain("d2")]]);
  expect(canvas.style.cursor).toBe("pointer");
  await userEvent.hover(canvas, { position: { x: 40, y: 360 } });
  await userEvent.hover(canvas, { position: { x: 41, y: 360 } });
  await expect.poll(() => onHover.mock.calls.length).toBe(2);
  expect(onHover.mock.calls).toEqual([[drain("d2")], [null]]);
  expect(canvas.style.cursor).toBe("");
});

test("a drain on the line wins over the transect", async () => {
  const onHover = vi.fn();
  const { canvas, pixel } = await renderLayerMap({ onHover });
  const d1 = pixel(testDrains[0]!.position);
  await userEvent.hover(canvas, { position: d1 });
  await expect.poll(() => onHover.mock.calls.length).toBe(1);
  expect(onHover).toHaveBeenLastCalledWith(drain("d1"));
  // Along the line, away from the drain: the transect.
  await userEvent.hover(canvas, { position: { x: d1.x + 60, y: d1.y } });
  await expect.poll(() => onHover.mock.calls.length).toBe(2);
  expect(onHover).toHaveBeenLastCalledWith({ kind: "transect", id: "t1" });
});

test("clicking a drain or a transect selects it; clicking empty map does not", async () => {
  const onSelect = vi.fn();
  const { canvas, pixel } = await renderLayerMap({ onSelect });
  const d2 = pixel(testDrains[1]!.position);
  await userEvent.click(canvas, { position: d2 });
  await expect.poll(() => onSelect.mock.calls.length).toBe(1);
  const d1 = pixel(testDrains[0]!.position);
  await userEvent.click(canvas, { position: { x: d1.x - 80, y: d1.y } });
  await expect.poll(() => onSelect.mock.calls.length).toBe(2);
  await userEvent.click(canvas, { position: { x: 40, y: 360 } });
  // A click on a target in between would have arrived by now.
  await userEvent.click(canvas, { position: d2 });
  await expect.poll(() => onSelect.mock.calls.length).toBe(3);
  expect(onSelect.mock.calls).toEqual([
    [drain("d2")],
    [{ kind: "transect", id: "t1" }],
    [drain("d2")],
  ]);
});

test("the hovered and selected props accent without a pointer", async () => {
  const { map, rerender } = await renderLayerMap({
    hovered: drain("d1"),
    selected: { kind: "transect", id: "t1" },
  });
  const state = (source: string, id: string) => map.getFeatureState({ source, id });
  expect(state(MAP_SOURCE_IDS.drains, "d1")).toEqual({ hover: true });
  expect(state(MAP_SOURCE_IDS.drains, "d2")).toEqual({});
  expect(state(MAP_SOURCE_IDS.transects, "t1")).toEqual({ selected: true });

  await rerender({ hovered: drain("d2"), selected: null });
  await expect.poll(() => state(MAP_SOURCE_IDS.drains, "d2")).toEqual({ hover: true });
  expect(state(MAP_SOURCE_IDS.drains, "d1")).toEqual({});
  expect(state(MAP_SOURCE_IDS.transects, "t1")).toEqual({});
});

test("a moved import change is accented with its old place", async () => {
  const { map } = await renderLayerMap({
    drains: undefined,
    transects: undefined,
    importChanges: [
      {
        id: "i1",
        change: "changed",
        position: { longitude, latitude },
        previousPosition: { longitude: longitude + 0.0002, latitude },
      },
    ],
    selected: { kind: "importChange", id: "i1" },
  });
  expect(map.getFeatureState({ source: MAP_SOURCE_IDS.importChanges, id: "i1" })).toEqual({
    selected: true,
  });
  expect(map.getFeatureState({ source: MAP_SOURCE_IDS.importMoves, id: "i1" })).toEqual({
    selected: true,
  });
});

test("a click on empty map reports its position and the meters per pixel; a click on a drain too", async () => {
  const onMapClick = vi.fn();
  const onSelect = vi.fn();
  const { map, canvas, pixel } = await renderLayerMap({ onMapClick, onSelect });
  // Bottom left: no drain and no transect line is near.
  const corner = map.unproject([40, 360]);
  const empty = { longitude: corner.lng, latitude: corner.lat };
  await userEvent.click(canvas, { position: { x: 40, y: 360 } });
  await expect.poll(() => onMapClick.mock.calls.length).toBe(1);
  const [position, metersPerPixel] = onMapClick.mock.calls[0] as [MapPosition, number];
  expect(Math.abs(position.longitude - empty.longitude)).toBeLessThan(1e-5);
  expect(Math.abs(position.latitude - empty.latitude)).toBeLessThan(1e-5);
  expect(metersPerPixel).toBeCloseTo(metersPerPixelAt(position.latitude, map.getZoom()), 9);
  expect(metersPerPixel).toBeCloseTo(
    (40075016.686 * Math.cos((position.latitude * Math.PI) / 180)) / (512 * 2 ** map.getZoom()),
    9,
  );
  expect(onSelect).not.toHaveBeenCalled();

  await userEvent.click(canvas, { position: pixel(testDrains[1]!.position) });
  await expect.poll(() => onMapClick.mock.calls.length).toBe(2);
  expect(onSelect).toHaveBeenCalledWith(drain("d2"));
});

test("the cursor is a crosshair with onMapClick, and a pointer over a target when onSelect is set", async () => {
  const { canvas, pixel } = await renderLayerMap({ onMapClick: vi.fn(), onSelect: vi.fn() });
  await userEvent.hover(canvas, { position: { x: 40, y: 360 } });
  await expect.poll(() => canvas.style.cursor).toBe("crosshair");
  await userEvent.hover(canvas, { position: pixel(testDrains[1]!.position) });
  await expect.poll(() => canvas.style.cursor).toBe("pointer");
});

test("waypoints are drawn above the transect lines and below the drains", async () => {
  const { map } = await renderLayerMap({
    waypoints: [{ longitude, latitude: latitude + 0.0002 }],
  });
  const ours = map
    .getStyle()
    .layers.map((layer) => layer.id)
    .filter((id) => id.startsWith("padvinder-"));
  expect(ours.indexOf(MAP_LAYER_IDS.waypoints)).toBeGreaterThan(
    ours.indexOf(MAP_LAYER_IDS.transectsLine),
  );
  expect(ours.indexOf(MAP_LAYER_IDS.waypoints)).toBeLessThan(
    ours.indexOf(MAP_LAYER_IDS.drainsCircle),
  );
  expect(map.getSource(MAP_SOURCE_IDS.waypoints)).toBeDefined();
});

test("the pointer is reported with the meters per pixel, and null when it leaves", async () => {
  const onMapPointerMove = vi.fn();
  const { map, canvas } = await renderLayerMap({ onMapPointerMove });
  await userEvent.hover(canvas, { position: { x: 40, y: 360 } });
  await expect.poll(() => onMapPointerMove.mock.calls.length).toBeGreaterThan(0);
  const [position, metersPerPixel] = onMapPointerMove.mock.lastCall as [MapPosition, number];
  const corner = map.unproject([40, 360]);
  expect(Math.abs(position.longitude - corner.lng)).toBeLessThan(1e-5);
  expect(Math.abs(position.latitude - corner.lat)).toBeLessThan(1e-5);
  expect(metersPerPixel).toBeCloseTo(metersPerPixelAt(position.latitude, map.getZoom()), 9);
  await userEvent.unhover(canvas);
  await expect.poll(() => onMapPointerMove.mock.lastCall?.[0]).toBeNull();
});

test("the preview line keeps its layer between the transect lines and the waypoints, also empty", async () => {
  const line = [
    [longitude, latitude],
    [longitude + 0.0005, latitude],
  ];
  const { map, rerender } = await renderLayerMap({
    waypoints: [{ longitude, latitude }],
    previewLine: { line, color: "#123456" },
  });
  const ours = () =>
    map
      .getStyle()
      .layers.map((layer) => layer.id)
      .filter((id) => id.startsWith("padvinder-"));
  expect(ours().indexOf(MAP_LAYER_IDS.previewLine)).toBeGreaterThan(
    ours().indexOf(MAP_LAYER_IDS.transectsLine),
  );
  expect(ours().indexOf(MAP_LAYER_IDS.previewLine)).toBeLessThan(
    ours().indexOf(MAP_LAYER_IDS.waypoints),
  );
  expect(map.getPaintProperty(MAP_LAYER_IDS.previewLine, "line-opacity")).toBe(0.5);
  await rerender({ waypoints: [{ longitude, latitude }], previewLine: null });
  expect(ours()).toContain(MAP_LAYER_IDS.previewLine);
  expect(map.getSource(MAP_SOURCE_IDS.previewLine)).toBeDefined();
});

test("the dev handle names the map by its label and is gone after unmount", async () => {
  const screen = await renderIdleMap("Kaart van het traject");
  const handle = window.padvinderMaps?.["Kaart van het traject"];
  expect(handle).toBeDefined();
  expect(typeof handle?.project).toBe("function");
  await screen.unmount();
  expect(window.padvinderMaps?.["Kaart van het traject"]).toBeUndefined();
});

test("with phone, a tap 15 px from a drain selects it", async () => {
  const onSelect = vi.fn();
  const onBackgroundClick = vi.fn();
  const { canvas, pixel } = await renderLayerMap({ phone: true, onSelect, onBackgroundClick });
  const d2 = pixel(testDrains[1]!.position);
  await userEvent.click(canvas, { position: { x: d2.x + 15, y: d2.y } });
  await expect.poll(() => onSelect.mock.calls.length).toBe(1);
  expect(onSelect).toHaveBeenCalledWith(drain("d2"));
  expect(onBackgroundClick).not.toHaveBeenCalled();
});

test("without phone, a tap 15 px from a drain is a click on empty map", async () => {
  const onSelect = vi.fn();
  const onBackgroundClick = vi.fn();
  const { canvas, pixel } = await renderLayerMap({ onSelect, onBackgroundClick });
  const d2 = pixel(testDrains[1]!.position);
  await userEvent.click(canvas, { position: { x: d2.x + 15, y: d2.y } });
  await expect.poll(() => onBackgroundClick.mock.calls.length).toBe(1);
  expect(onSelect).not.toHaveBeenCalled();
});

test("with phone, a tap near a drain on a line selects the drain", async () => {
  const onSelect = vi.fn();
  const { canvas, pixel } = await renderLayerMap({ phone: true, onSelect });
  const d1 = pixel(testDrains[0]!.position);
  await userEvent.click(canvas, { position: { x: d1.x + 15, y: d1.y + 2 } });
  await expect.poll(() => onSelect.mock.calls.length).toBe(1);
  expect(onSelect).toHaveBeenCalledWith(drain("d1"));
  // Along the line, far from both drains: the route.
  await userEvent.click(canvas, { position: { x: d1.x + 80, y: d1.y + 15 } });
  await expect.poll(() => onSelect.mock.calls.length).toBe(2);
  expect(onSelect).toHaveBeenLastCalledWith({ kind: "transect", id: "t1" });
});

test("with phone, a tap on empty map calls onBackgroundClick, and onMapClick still", async () => {
  const onSelect = vi.fn();
  const onBackgroundClick = vi.fn();
  const onMapClick = vi.fn();
  const { canvas } = await renderLayerMap({
    phone: true,
    onSelect,
    onBackgroundClick,
    onMapClick,
  });
  await userEvent.click(canvas, { position: { x: 40, y: 360 } });
  await expect.poll(() => onBackgroundClick.mock.calls.length).toBe(1);
  expect(onSelect).not.toHaveBeenCalled();
  await expect.poll(() => onMapClick.mock.calls.length).toBe(1);
});

test("with phone there are no zoom buttons; without, there are", async () => {
  const phone = await renderLayerMap({ phone: true });
  expect(phone.screen.container.querySelector('button[aria-label="Zoom in"]')).toBeNull();
  await phone.screen.unmount();
  const portal = await renderLayerMap();
  await expect.element(portal.screen.getByRole("button", { name: "Zoom in" })).toBeVisible();
  await expect.element(portal.screen.getByRole("button", { name: "Zoom uit" })).toBeVisible();
});

test("the compass shows only while the map is turned, and a tap turns it north", async () => {
  const { screen, map } = await renderLayerMap({
    phone: true,
    view: { center: MAP_FIXTURE_CENTER, zoom: 16, bearing: 30 },
  });
  const compass = screen.getByRole("button", { name: "Draai de kaart terug naar het noorden" });
  await expect.element(compass).toBeVisible();
  expect(map.getBearing()).toBe(30);
  await compass.click();
  // resetNorth eases for a second; SwiftShader draws slowly.
  await expect.poll(() => map.getBearing(), { timeout: 10_000 }).toBe(0);
  await expect
    .poll(() =>
      screen.container.querySelector('button[aria-label="Draai de kaart terug naar het noorden"]'),
    )
    .toBeNull();
  map.setBearing(-45);
  await expect.element(compass).toBeVisible();
});

test("with phone two fingers turn the map; Shift and an arrow key still do not", async () => {
  const { map } = await renderLayerMap({ phone: true });
  expect(map.touchZoomRotate._rotationDisabled).toBe(false);
  expect(map.keyboard._rotationDisabled).toBe(true);
  expect(map.dragRotate.isEnabled()).toBe(false);
});

test("without phone the map does not turn, and has no compass", async () => {
  const { screen, map } = await renderLayerMap({
    view: { center: MAP_FIXTURE_CENTER, zoom: 16, bearing: 30 },
  });
  expect(map.touchZoomRotate._rotationDisabled).toBe(true);
  expect(map.keyboard._rotationDisabled).toBe(true);
  expect(
    screen.container.querySelector('button[aria-label="Draai de kaart terug naar het noorden"]'),
  ).toBeNull();
});

test("the controls sit below the compass, both lifted by bottomInset", async () => {
  const inset = 120;
  const { screen } = await renderLayerMap({
    phone: true,
    view: { center: MAP_FIXTURE_CENTER, zoom: 16, bearing: 30 },
    bottomInset: inset,
    controls: (
      <button type="button" aria-label="Mijn locatie" style={{ width: 44, height: 44 }}>
        L
      </button>
    ),
  });
  const compass = screen.getByRole("button", { name: "Draai de kaart terug naar het noorden" });
  const control = screen.getByRole("button", { name: "Mijn locatie" });
  await expect.element(compass).toBeVisible();
  await expect.element(control).toBeVisible();
  const root = screen.container.querySelector("[data-map-state]")!.getBoundingClientRect();
  const compassBox = compass.element().getBoundingClientRect();
  const controlBox = control.element().getBoundingClientRect();
  expect(compassBox.bottom).toBeLessThanOrEqual(controlBox.top);
  expect(root.bottom - controlBox.bottom).toBeGreaterThanOrEqual(inset);
  expect(compassBox.width).toBeGreaterThanOrEqual(44);
  expect(compassBox.height).toBeGreaterThanOrEqual(44);
  const attribution = screen.container
    .querySelector(".maplibregl-ctrl-attrib")!
    .getBoundingClientRect();
  expect(controlBox.bottom).toBeLessThanOrEqual(attribution.top);
  expect(root.bottom - attribution.bottom).toBeGreaterThanOrEqual(inset);
});

test("a location draws its accuracy under the drains and its dot above them", async () => {
  const location = { position: { longitude, latitude: latitude + 0.0003 }, accuracyM: 40 };
  const { map } = await renderLayerMap({ phone: true, location });
  const source = map.getSource<GeoJSONSource>(MAP_SOURCE_IDS.location);
  expect(source).toBeDefined();
  const data = (await source!.getData()) as FeatureCollection;
  const points = data.features.filter((f) => f.geometry.type === "Point");
  expect(points.map((f) => (f.geometry as Point).coordinates)).toEqual([
    [longitude, latitude + 0.0003],
  ]);
  expect(data.features.some((f) => f.geometry.type === "Polygon")).toBe(true);
  const ours = map
    .getStyle()
    .layers.map((layer) => layer.id)
    .filter((id) => id.startsWith("padvinder-"));
  expect(ours.indexOf(MAP_LAYER_IDS.locationAccuracy)).toBeLessThan(
    ours.indexOf(MAP_LAYER_IDS.drainsCircle),
  );
  expect(ours.indexOf(MAP_LAYER_IDS.locationDot)).toBeGreaterThan(
    ours.indexOf(MAP_LAYER_IDS.drainsLabel),
  );
  expect(ours.indexOf(MAP_LAYER_IDS.locationHalo)).toBeLessThan(
    ours.indexOf(MAP_LAYER_IDS.locationDot),
  );
});

test("confineTo keeps the view on the box: no zooming out past it, no closer than 10 m", async () => {
  const [lng, lat] = [MAP_FIXTURE_CENTER.longitude, MAP_FIXTURE_CENTER.latitude];
  const box: [number, number, number, number] = [lng - 0.01, lat - 0.005, lng + 0.01, lat + 0.005];
  // The box widened to the map's shape (600 by 400): the view never leaves it.
  const [west, south, east, north] = confineLimits(box, 600, 400).maxBounds;
  const onLoad = vi.fn();
  const onMoveEnd = vi.fn();
  const { map } = await renderLayerMap({
    view: { bounds: box, padding: 0 },
    confineTo: box,
    onLoad,
    onMoveEnd,
  });
  expect(onLoad).toHaveBeenCalledTimes(1);
  const fitted = map.getZoom();

  map.jumpTo({ zoom: fitted - 2 });
  expect(map.getZoom()).toBeCloseTo(fitted, 1);
  const bounds = map.getBounds();
  const slack = 1e-6;
  expect(bounds.getWest()).toBeGreaterThanOrEqual(west - slack);
  expect(bounds.getEast()).toBeLessThanOrEqual(east + slack);
  expect(bounds.getSouth()).toBeGreaterThanOrEqual(south - slack);
  expect(bounds.getNorth()).toBeLessThanOrEqual(north + slack);
  // Zoomed out as far as it goes, the whole box shows.
  expect(bounds.getWest()).toBeLessThanOrEqual(box[0] + slack);
  expect(bounds.getEast()).toBeGreaterThanOrEqual(box[2] - slack);

  map.jumpTo({ zoom: 24 });
  expect(600 * metersPerPixelAt(map.getCenter().lat, map.getZoom())).toBeCloseTo(10, 0);
  await expect.poll(() => onMoveEnd.mock.calls.length).toBeGreaterThan(0);
  expect(onMoveEnd.mock.lastCall![0]).toMatchObject({ zoom: map.getZoom(), bearing: 0 });
});

test("a pulse grows the drain's circle and ends without a feature state", async () => {
  const { map } = await renderLayerMap();
  const target = { source: MAP_SOURCE_IDS.drains, id: testDrains[0]!.id };
  pulseDrain(map, target.id);
  await expect.poll(() => map.getFeatureState(target).pulse ?? 0).toBeGreaterThan(0.5);
  await expect.poll(() => map.getFeatureState(target).pulse, { timeout: 2000 }).toBeUndefined();
});
