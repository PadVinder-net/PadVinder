import { describe, expect, test } from "vitest";
import { circlePolygon, locationFeatures } from "./location";
import type { MapPosition } from "./map-types";

const EARTH_RADIUS_M = 6_371_008.8;

/** The great-circle distance in meters (haversine). */
function haversine(a: MapPosition, b: MapPosition): number {
  const rad = Math.PI / 180;
  const dLat = (b.latitude - a.latitude) * rad;
  const dLon = (b.longitude - a.longitude) * rad;
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(a.latitude * rad) * Math.cos(b.latitude * rad) * Math.sin(dLon / 2) ** 2;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.sqrt(h));
}

const center: MapPosition = { longitude: 5.17456, latitude: 52.03222 };

describe("circlePolygon", () => {
  test("is closed and every vertex lies radiusM from the center", () => {
    for (const radiusM of [5, 40, 2500]) {
      const polygon = circlePolygon(center, radiusM);
      expect(polygon.type).toBe("Polygon");
      expect(polygon.coordinates).toHaveLength(1);
      const ring = polygon.coordinates[0]!;
      expect(ring).toHaveLength(65);
      expect(ring[64]).toEqual(ring[0]);
      for (const [longitude, latitude] of ring) {
        const distance = haversine(center, { longitude: longitude!, latitude: latitude! });
        expect(Math.abs(distance - radiusM) / radiusM).toBeLessThan(0.001);
      }
    }
  });

  test("takes the number of steps", () => {
    expect(circlePolygon(center, 10, 8).coordinates[0]).toHaveLength(9);
  });
});

describe("locationFeatures", () => {
  test("gives the accuracy circle and the dot at the position", () => {
    const { accuracy, dot } = locationFeatures({ position: center, accuracyM: 40 });
    expect(dot.features).toHaveLength(1);
    expect(dot.features[0]!.geometry).toEqual({
      type: "Point",
      coordinates: [center.longitude, center.latitude],
    });
    expect(accuracy.features).toHaveLength(1);
    expect(accuracy.features[0]!.geometry).toEqual(circlePolygon(center, 40));
  });
});
