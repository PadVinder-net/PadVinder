import type { Feature, FeatureCollection, Point, Polygon, Position } from "geojson";
import type { MapLocation, MapPosition } from "./map-types";

/** The mean radius of the earth, in meters. */
const EARTH_RADIUS_M = 6_371_008.8;

/** A circle of `radiusM` meters around `center` on a sphere, as a closed ring of `steps` sides. */
export function circlePolygon(center: MapPosition, radiusM: number, steps = 64): Polygon {
  const rad = Math.PI / 180;
  const lat1 = center.latitude * rad;
  const lon1 = center.longitude * rad;
  const angular = radiusM / EARTH_RADIUS_M;
  const ring: Position[] = [];
  for (let step = 0; step < steps; step++) {
    const bearing = (2 * Math.PI * step) / steps;
    const lat2 = Math.asin(
      Math.sin(lat1) * Math.cos(angular) + Math.cos(lat1) * Math.sin(angular) * Math.cos(bearing),
    );
    const lon2 =
      lon1 +
      Math.atan2(
        Math.sin(bearing) * Math.sin(angular) * Math.cos(lat1),
        Math.cos(angular) - Math.sin(lat1) * Math.sin(lat2),
      );
    ring.push([lon2 / rad, lat2 / rad]);
  }
  ring.push([...ring[0]!]);
  return { type: "Polygon", coordinates: [ring] };
}

/** The circle of the accuracy and the dot, for the location layers. */
export function locationFeatures(location: MapLocation): {
  accuracy: FeatureCollection<Polygon>;
  dot: FeatureCollection<Point>;
} {
  const { position, accuracyM } = location;
  const accuracy: Feature<Polygon> = {
    type: "Feature",
    geometry: circlePolygon(position, accuracyM),
    properties: {},
  };
  const dot: Feature<Point> = {
    type: "Feature",
    geometry: { type: "Point", coordinates: [position.longitude, position.latitude] },
    properties: {},
  };
  return {
    accuracy: { type: "FeatureCollection", features: [accuracy] },
    dot: { type: "FeatureCollection", features: [dot] },
  };
}
