import { describe, expect, test } from "vitest";
import {
  drainFeatures,
  importChangeFeatures,
  importMoveFeatures,
  mapBounds,
  transectFeatures,
  previewLineFeatures,
  waypointFeatures,
} from "./features";
import { MAP_COLORS } from "./map-colors";

const position = { longitude: 5.17, latitude: 52.03 };

describe("drainFeatures", () => {
  test("a drain on no transect is white with a dark ring", () => {
    expect(
      drainFeatures([{ id: "d1", position, variant: "plain", color: null }]).features[0],
    ).toMatchObject({
      geometry: { type: "Point", coordinates: [5.17, 52.03] },
      properties: {
        id: "d1",
        fill: "#ffffff",
        stroke: "#1f2937",
        strokeWidth: 2,
        radius: 6,
        label: null,
        ringImage: null,
      },
    });
  });

  test("a drain on a transect takes its colour with a white ring", () => {
    expect(
      drainFeatures([{ id: "d1", position, variant: "plain", color: "#2563eb" }]).features[0]
        ?.properties,
    ).toMatchObject({ fill: "#2563eb", stroke: "#ffffff", strokeWidth: 1.5, radius: 6 });
  });

  test("far from a street gives an orange ring over the transect colour", () => {
    const [onTransect, off] = drainFeatures([
      { id: "d1", position, variant: "plain", color: "#2563eb", farFromStreet: true },
      { id: "d2", position, variant: "plain", color: null, farFromStreet: true },
    ]).features;
    expect(onTransect?.properties).toMatchObject({
      fill: "#2563eb",
      stroke: MAP_COLORS.farFromStreetRing,
      strokeWidth: 3,
    });
    expect(off?.properties).toMatchObject({
      fill: MAP_COLORS.noTransectFill,
      stroke: MAP_COLORS.farFromStreetRing,
      strokeWidth: 3,
    });
  });

  test("a numbered drain shows its number", () => {
    const [coloured, none] = drainFeatures([
      { id: "d1", position, variant: "numbered", color: "#2563eb", number: 3 },
      { id: "d2", position, variant: "numbered", color: null, number: 4 },
    ]).features;
    expect(coloured?.properties).toMatchObject({
      label: "3",
      radius: 9,
      fill: "#2563eb",
      stroke: "#ffffff",
    });
    expect(none?.properties).toMatchObject({
      label: "4",
      fill: MAP_COLORS.noTransectFill,
      stroke: MAP_COLORS.noTransectRing,
    });
  });

  test("the next numbered drain is larger with a thick accent ring", () => {
    const [next, other] = drainFeatures([
      { id: "d1", position, variant: "numbered", color: "#2563eb", number: 3, next: true },
      { id: "d2", position, variant: "numbered", color: "#2563eb", number: 4 },
    ]).features;
    expect(next?.properties).toMatchObject({
      label: "3",
      radius: 12,
      stroke: MAP_COLORS.accent,
      strokeWidth: 4,
    });
    expect(other?.properties.radius).toBe(9);
  });

  test("a numbered label is dark on a white fill and white on a coloured one", () => {
    const [coloured, none] = drainFeatures([
      { id: "d1", position, variant: "numbered", color: "#2563eb", number: 3 },
      { id: "d2", position, variant: "numbered", color: null, number: 4 },
    ]).features;
    expect(coloured?.properties.labelColor).toBe(MAP_COLORS.label);
    expect(none?.properties.labelColor).toBe(MAP_COLORS.accent);
  });

  test("a numbered drain without a number has no label", () => {
    expect(
      drainFeatures([{ id: "d1", position, variant: "numbered", color: "#2563eb" }]).features[0]
        ?.properties.label,
    ).toBeNull();
  });

  test("a drain along the line but not on it is a dashed ring", () => {
    expect(
      drainFeatures([{ id: "d1", position, variant: "along" }]).features[0]?.properties,
    ).toMatchObject({
      fill: MAP_COLORS.noTransectFill,
      strokeWidth: 0,
      ringImage: "padvinder-ring-dark",
    });
  });

  test("a muted drain is grey and small", () => {
    expect(
      drainFeatures([{ id: "d1", position, variant: "muted" }]).features[0]?.properties,
    ).toMatchObject({ fill: MAP_COLORS.muted, stroke: "#ffffff", strokeWidth: 1, radius: 5 });
  });
});

describe("transectFeatures", () => {
  test("a transect keeps its colour and a muted one is grey", () => {
    const line = [
      [5.1, 52.0],
      [5.2, 52.1],
    ];
    const [a, b] = transectFeatures([
      { id: "t1", line, color: "#2563eb" },
      { id: "t2", line, color: "#2563eb", muted: true },
    ]).features;
    expect(a).toMatchObject({
      geometry: { type: "LineString", coordinates: line },
      properties: { id: "t1", color: "#2563eb" },
    });
    expect(b?.properties).toEqual({ id: "t2", color: MAP_COLORS.muted });
  });
});

describe("importChangeFeatures", () => {
  test("an import change takes the colour of its kind; missing is a dashed grey ring", () => {
    const kinds = ["new", "changed", "unchanged", "missing"] as const;
    const features = importChangeFeatures(
      kinds.map((change) => ({ id: change, position, change })),
    ).features;
    expect(features.map((f) => f.properties.fill)).toEqual([
      MAP_COLORS.importNew,
      MAP_COLORS.importChanged,
      MAP_COLORS.importUnchanged,
      "rgba(0,0,0,0)",
    ]);
    expect(features[0]?.properties).toMatchObject({
      stroke: "#ffffff",
      strokeWidth: 1.5,
      radius: 6,
      ringImage: null,
    });
    expect(features[3]?.properties).toMatchObject({
      strokeWidth: 0,
      ringImage: "padvinder-ring-grey",
    });
  });
});

describe("importMoveFeatures", () => {
  test("a moved drain gets a connector and its previous place", () => {
    const previous = { longitude: 5.16, latitude: 52.02 };
    const { features } = importMoveFeatures([
      { id: "c1", position, change: "changed", previousPosition: previous },
      { id: "c2", position, change: "new" },
    ]);
    expect(features).toHaveLength(2);
    expect(features[0]).toMatchObject({
      geometry: {
        type: "LineString",
        coordinates: [
          [5.16, 52.02],
          [5.17, 52.03],
        ],
      },
      properties: { id: "c1", kind: "connector" },
    });
    expect(features[1]).toMatchObject({
      geometry: { type: "Point", coordinates: [5.16, 52.02] },
      properties: { id: "c1", kind: "previous", ringImage: "padvinder-ring-orange" },
    });
  });
});

describe("waypointFeatures", () => {
  test("waypoints are points in order, and mapBounds spans them", () => {
    const waypoints = [
      { longitude: 5.1, latitude: 52.0 },
      { longitude: 5.3, latitude: 52.2 },
    ];
    expect(waypointFeatures(waypoints).features).toEqual([
      {
        type: "Feature",
        geometry: { type: "Point", coordinates: [5.1, 52.0] },
        properties: { id: "w0" },
      },
      {
        type: "Feature",
        geometry: { type: "Point", coordinates: [5.3, 52.2] },
        properties: { id: "w1" },
      },
    ]);
    expect(waypointFeatures([]).features).toEqual([]);
    expect(mapBounds({ waypoints })).toEqual([5.1, 52.0, 5.3, 52.2]);
  });
});

describe("previewLineFeatures", () => {
  test("one line in its color, and nothing for no preview or a single point", () => {
    const line = [
      [5.1, 52.0],
      [5.2, 52.1],
    ];
    expect(previewLineFeatures({ line, color: "#123456" }).features).toEqual([
      {
        type: "Feature",
        geometry: { type: "LineString", coordinates: line },
        properties: { id: "preview", color: "#123456" },
      },
    ]);
    expect(previewLineFeatures(null).features).toEqual([]);
    expect(previewLineFeatures({ line: [[5.1, 52.0]], color: "#123456" }).features).toEqual([]);
  });
});

describe("mapBounds", () => {
  test("spans drains, lines and previous places, and is null for nothing", () => {
    expect(mapBounds({})).toBeNull();
    expect(mapBounds({ drains: [], transects: [], importChanges: [] })).toBeNull();
    expect(
      mapBounds({
        drains: [{ id: "d", position: { longitude: 5.1, latitude: 52.0 }, variant: "plain" }],
        transects: [
          {
            id: "t",
            color: "#000000",
            line: [
              [5.2, 52.1],
              [5.15, 52.05],
            ],
          },
        ],
        importChanges: [
          {
            id: "c",
            position: { longitude: 5.12, latitude: 52.02 },
            change: "changed",
            previousPosition: { longitude: 5.05, latitude: 51.99 },
          },
        ],
      }),
    ).toEqual([5.05, 51.99, 5.2, 52.1]);
  });
});
