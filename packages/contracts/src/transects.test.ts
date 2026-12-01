import { expect, test } from "vitest";
import {
  TRANSECT_COLORS,
  createTransectRequestSchema,
  transectNameSchema,
  transectRouteSchema,
  updateTransectRequestSchema,
} from "./transects";

const line = {
  type: "LineString",
  coordinates: [
    [5.172, 52.032],
    [5.176, 52.032],
  ],
};
const waypoints = {
  type: "MultiPoint",
  coordinates: [
    [5.172, 52.032],
    [5.176, 52.032],
  ],
};
const route = { waypoints, line, drainIds: [] };
const workingGroupId = "0192f6a0-0000-7000-8000-000000000001";
const drainId = "0192f6a0-0000-7000-8000-000000000002";

test("a route needs two waypoints and two line coordinates inside the Netherlands", () => {
  expect(transectRouteSchema.safeParse(route).success).toBe(true);
  const result = transectRouteSchema.safeParse({
    waypoints,
    line: { ...line, coordinates: [[5.172, 52.032]] },
    drainIds: [],
  });
  expect(result.error?.issues[0]?.path).toEqual(["line", "coordinates"]);
  const outside = transectRouteSchema.safeParse({
    waypoints,
    line: {
      ...line,
      coordinates: [
        [0, 0],
        [1, 1],
      ],
    },
    drainIds: [],
  });
  expect(outside.success).toBe(false);
  expect(outside.error?.issues[0]?.path).toEqual(["line", "coordinates"]);
  const fewWaypoints = transectRouteSchema.safeParse({
    ...route,
    waypoints: { ...waypoints, coordinates: [[5.172, 52.032]] },
  });
  expect(fewWaypoints.error?.issues[0]?.path).toEqual(["waypoints", "coordinates"]);
});

test("a drain ID twice is refused", () => {
  const result = transectRouteSchema.safeParse({ ...route, drainIds: [drainId, drainId] });
  expect(result.success).toBe(false);
  expect(result.error?.issues[0]?.path).toEqual(["drainIds"]);
});

test("an update needs a field besides updatedAt, and refuses an unknown one", () => {
  const updatedAt = "2026-12-01T10:00:00.123456+00:00";
  expect(updateTransectRequestSchema.safeParse({ updatedAt }).success).toBe(false);
  expect(updateTransectRequestSchema.safeParse({ updatedAt, active: false }).success).toBe(true);
  expect(
    updateTransectRequestSchema.safeParse({ updatedAt, kind: "regular", active: true }).success,
  ).toBe(false);
});

test("a create makes kind drain only, and is active unless it says otherwise", () => {
  expect(
    createTransectRequestSchema.parse({
      workingGroupId,
      name: " Rondje  Noord ",
      kind: "drain",
      route,
    }).active,
  ).toBe(true);
  expect(
    createTransectRequestSchema.safeParse({ workingGroupId, name: "x", kind: "regular", route })
      .success,
  ).toBe(false);
});

test("a name with @ is refused", () => {
  expect(transectNameSchema.safeParse("a@b").success).toBe(false);
  expect(transectNameSchema.parse("  Rondje ")).toBe("Rondje");
});

test("the palette has eight distinct colours and none of the map's orange or grey", () => {
  expect(new Set(TRANSECT_COLORS).size).toBe(8);
  expect(TRANSECT_COLORS).not.toContain("#f97316");
  expect(TRANSECT_COLORS).not.toContain("#9ca3af");
});
