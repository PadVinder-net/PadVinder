import { validateStyleMin } from "@maplibre/maplibre-gl-style-spec";
import { describe, expect, test } from "vitest";
import {
  MAP_HIT_LAYER_IDS,
  MAP_LAYER_IDS,
  MAP_SOURCE_IDS,
  MAP_TAP_BOX_PX,
  drainLayers,
  importLayers,
  locationLayers,
  pickTapTarget,
  sortMapLayers,
  targetFromFeatures,
  transectLayers,
  previewLineLayers,
  waypointLayers,
} from "./layers";

const all = () => [
  ...transectLayers(),
  ...previewLineLayers(),
  ...waypointLayers(),
  ...locationLayers(),
  ...importLayers(),
  ...drainLayers(),
];

describe("layers", () => {
  test("every layer validates against the MapLibre style spec", () => {
    const style = {
      version: 8,
      glyphs: "https://example.test/{fontstack}/{range}.pbf",
      sources: Object.fromEntries(
        Object.values(MAP_SOURCE_IDS).map((id) => [
          id,
          {
            type: "geojson",
            data: { type: "FeatureCollection", features: [] },
            promoteId: "id",
          },
        ]),
      ),
      layers: sortMapLayers(all()),
    };
    expect(validateStyleMin(style as never)).toEqual([]);
  });

  test("the preview line is drawn at half opacity in its feature's color, with no hit layer", () => {
    const [layer] = previewLineLayers();
    expect(previewLineLayers()).toHaveLength(1);
    expect(layer).toMatchObject({
      id: MAP_LAYER_IDS.previewLine,
      type: "line",
      paint: { "line-color": ["get", "color"], "line-opacity": 0.5 },
    });
    expect(MAP_HIT_LAYER_IDS).not.toContain(MAP_LAYER_IDS.previewLine);
  });

  test("layers come in the documented order, hit layers on top", () => {
    const ids: string[] = Object.values(MAP_LAYER_IDS);
    expect(ids.slice(-3)).toEqual([...MAP_HIT_LAYER_IDS]);
    expect(sortMapLayers(all()).map((l) => l.id)).toEqual(ids);
    expect(
      sortMapLayers([
        ...drainLayers(),
        ...locationLayers(),
        ...waypointLayers(),
        ...importLayers(),
        ...previewLineLayers(),
        ...transectLayers(),
      ]).map((l) => l.id),
    ).toEqual(ids);
    for (const layers of [
      transectLayers(),
      previewLineLayers(),
      waypointLayers(),
      locationLayers(),
      drainLayers(),
      importLayers(),
    ]) {
      const order = layers.map((l) => ids.indexOf(l.id));
      expect(order).toEqual([...order].sort((a, b) => a - b));
      expect(order).not.toContain(-1);
    }
    expect(ids.slice(0, 13)).toEqual([
      "padvinder-transects-casing",
      "padvinder-transects-line",
      "padvinder-preview-line",
      "padvinder-waypoints",
      "padvinder-location-accuracy",
      "padvinder-location-dot",
      "padvinder-import-moves-connector",
      "padvinder-import-moves-previous",
      "padvinder-drains-circle",
      "padvinder-drains-ring",
      "padvinder-drains-label",
      "padvinder-import-changes-circle",
      "padvinder-import-changes-ring",
    ]);
  });

  test("the location layers lie above the transect lines and under the drains", () => {
    const ids = sortMapLayers(all()).map((l) => l.id);
    for (const id of [MAP_LAYER_IDS.locationAccuracy, MAP_LAYER_IDS.locationDot]) {
      expect(ids.indexOf(id)).toBeGreaterThan(ids.indexOf(MAP_LAYER_IDS.transectsLine));
      expect(ids.indexOf(id)).toBeLessThan(ids.indexOf(MAP_LAYER_IDS.drainsCircle));
    }
    expect(ids.indexOf(MAP_LAYER_IDS.locationAccuracy)).toBeLessThan(
      ids.indexOf(MAP_LAYER_IDS.locationDot),
    );
    expect(locationLayers().map((l) => l.id)).not.toContain(MAP_HIT_LAYER_IDS[0]);
  });

  test("the drain label takes its colour from the feature", () => {
    const label = drainLayers().find((layer) => layer.id === MAP_LAYER_IDS.drainsLabel);
    expect((label as { paint: Record<string, unknown> }).paint["text-color"]).toEqual([
      "get",
      "labelColor",
    ]);
  });

  test("every layer reads one of the map's sources", () => {
    const sources = new Set<string>(Object.values(MAP_SOURCE_IDS));
    for (const layer of all()) expect(sources.has((layer as { source: string }).source)).toBe(true);
  });
});

describe("targetFromFeatures", () => {
  test("a drain under the pointer wins over a transect", () => {
    expect(
      targetFromFeatures([
        { layer: { id: MAP_LAYER_IDS.transectsHit }, properties: { id: "t1" } },
        { layer: { id: MAP_LAYER_IDS.drainsHit }, properties: { id: "d1" } },
      ]),
    ).toEqual({ kind: "drain", id: "d1" });
  });

  test("an import change and a lone transect are found", () => {
    expect(
      targetFromFeatures([
        { layer: { id: MAP_LAYER_IDS.importChangesHit }, properties: { id: "c1" } },
      ]),
    ).toEqual({ kind: "importChange", id: "c1" });
    expect(
      targetFromFeatures([{ layer: { id: MAP_LAYER_IDS.transectsHit }, properties: { id: "t1" } }]),
    ).toEqual({ kind: "transect", id: "t1" });
  });

  test("features of other layers, and no features, give null", () => {
    expect(targetFromFeatures([{ layer: { id: "water" }, properties: { id: "w" } }])).toBeNull();
    expect(
      targetFromFeatures([{ layer: { id: MAP_LAYER_IDS.drainsHit }, properties: null }]),
    ).toBeNull();
    expect(targetFromFeatures([])).toBeNull();
    expect(targetFromFeatures(undefined)).toBeNull();
  });
});

describe("pickTapTarget", () => {
  const drainAt = (id: string, x: number, y: number) => ({
    layerId: MAP_LAYER_IDS.drainsHit,
    id,
    pixel: { x, y },
  });
  const line = { layerId: MAP_LAYER_IDS.transectsHit, id: "t" };

  test("the nearest drain wins", () => {
    expect(
      pickTapTarget([drainAt("a", 110, 100), drainAt("b", 104, 103)], { x: 100, y: 100 }),
    ).toEqual({ kind: "drain", id: "b" });
  });

  test("a drain beats a route", () => {
    expect(pickTapTarget([line, drainAt("a", 120, 100)], { x: 100, y: 100 })).toEqual({
      kind: "drain",
      id: "a",
    });
  });

  test("an import change is a point too", () => {
    expect(
      pickTapTarget(
        [
          drainAt("far", 130, 100),
          { layerId: MAP_LAYER_IDS.importChangesHit, id: "c", pixel: { x: 101, y: 100 } },
        ],
        { x: 100, y: 100 },
      ),
    ).toEqual({ kind: "importChange", id: "c" });
  });

  test("a route when no drain is in the box; nothing when nothing is", () => {
    expect(pickTapTarget([line], { x: 0, y: 0 })).toEqual({ kind: "transect", id: "t" });
    expect(pickTapTarget([], { x: 0, y: 0 })).toBeNull();
    expect(pickTapTarget([{ layerId: "water", id: "w" }], { x: 0, y: 0 })).toBeNull();
  });

  test("the tap box is 44 CSS pixels", () => {
    expect(MAP_TAP_BOX_PX).toBe(44);
  });
});
