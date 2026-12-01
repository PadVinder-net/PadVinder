import type { Feature, FeatureCollection, LineString, Position } from "geojson";

export type OverpassNode = { type: "node"; id: number; lat: number; lon: number };
export type OverpassWay = {
  type: "way";
  id: number;
  nodes: number[];
  tags?: Record<string, string>;
};
export type OverpassElement = OverpassNode | OverpassWay;

export type SegmentProperties = { wayId: number; highway: string; name: string | null };
export type Network = FeatureCollection<LineString, SegmentProperties>;
export type Bbox = [west: number, south: number, east: number, north: number];

export const WALKABLE_HIGHWAYS = [
  "footway",
  "path",
  "pedestrian",
  "living_street",
  "residential",
  "service",
  "unclassified",
  "tertiary",
  "secondary",
  "primary",
  "cycleway",
  "steps",
  "track",
];

export function isWalkable(tags: Record<string, string>): boolean {
  if (!WALKABLE_HIGHWAYS.includes(tags.highway ?? "")) return false;
  if (tags.motorroad === "yes") return false;
  if (tags.foot === "no") return false;
  if ((tags.access === "no" || tags.access === "private") && tags.foot !== "yes") return false;
  return true;
}

const EARTH_RADIUS_M = 6371008.8;
const rad = (degrees: number) => (degrees * Math.PI) / 180;

/** Haversine distance in meters between two [longitude, latitude] positions. */
export function distanceMeters(a: Position, b: Position): number {
  const dLat = rad(b[1]! - a[1]!);
  const dLon = rad(b[0]! - a[0]!);
  const h =
    Math.sin(dLat / 2) ** 2 + Math.cos(rad(a[1]!)) * Math.cos(rad(b[1]!)) * Math.sin(dLon / 2) ** 2;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.sqrt(h));
}

export function cutWaysAtSharedNodes(elements: OverpassElement[]): Network {
  const nodes = new Map<number, Position>();
  const ways: OverpassWay[] = [];
  for (const element of elements) {
    if (element.type === "node") nodes.set(element.id, [element.lon, element.lat]);
    else if (element.type === "way" && isWalkable(element.tags ?? {})) ways.push(element);
  }
  // Every occurrence counts, so a node a way visits twice is a cut point too.
  const uses = new Map<number, number>();
  for (const way of ways) for (const id of way.nodes) uses.set(id, (uses.get(id) ?? 0) + 1);

  const features: Feature<LineString, SegmentProperties>[] = [];
  for (const way of ways) {
    const properties: SegmentProperties = {
      wayId: way.id,
      highway: way.tags!.highway!,
      name: way.tags?.name ?? null,
    };
    let current: Position[] = [];
    const ids = way.nodes.filter((id) => nodes.has(id));
    ids.forEach((id, index) => {
      current.push(nodes.get(id)!);
      const last = index === ids.length - 1;
      if (current.length >= 2 && (last || uses.get(id)! > 1)) {
        features.push({
          type: "Feature",
          properties: { ...properties },
          geometry: { type: "LineString", coordinates: current },
        });
        current = [nodes.get(id)!];
      }
    });
  }
  return { type: "FeatureCollection", features };
}

export function densify(network: Network, maxSpacingMeters: number): Network {
  return {
    type: "FeatureCollection",
    features: network.features.map((feature) => {
      const source = feature.geometry.coordinates;
      const coordinates: Position[] = [source[0]!];
      for (let i = 1; i < source.length; i++) {
        const from = source[i - 1]!;
        const to = source[i]!;
        const parts = Math.ceil(distanceMeters(from, to) / maxSpacingMeters);
        for (let part = 1; part < parts; part++) {
          const t = part / parts;
          coordinates.push([from[0]! + (to[0]! - from[0]!) * t, from[1]! + (to[1]! - from[1]!) * t]);
        }
        coordinates.push(to);
      }
      return { ...feature, geometry: { type: "LineString", coordinates } };
    }),
  };
}

export function waysWithin(elements: OverpassElement[], bbox: Bbox): OverpassElement[] {
  const [west, south, east, north] = bbox;
  const nodes = new Map<number, OverpassNode>();
  for (const element of elements) if (element.type === "node") nodes.set(element.id, element);
  const inside = (id: number) => {
    const node = nodes.get(id);
    return (
      node !== undefined &&
      node.lon >= west &&
      node.lon <= east &&
      node.lat >= south &&
      node.lat <= north
    );
  };
  const ways: OverpassWay[] = [];
  const kept = new Map<number, OverpassNode>();
  for (const element of elements) {
    if (element.type !== "way" || !element.nodes.some(inside)) continue;
    ways.push(element);
    for (const id of element.nodes) {
      const node = nodes.get(id);
      if (node) kept.set(id, node);
    }
  }
  return [...kept.values(), ...ways];
}

export function bboxAround([longitude, latitude]: Position, halfSizeMeters: number): Bbox {
  const dLat = (halfSizeMeters / EARTH_RADIUS_M) * (180 / Math.PI);
  const dLon = dLat / Math.cos(rad(latitude!));
  return [longitude! - dLon, latitude! - dLat, longitude! + dLon, latitude! + dLat];
}

export function uniqueCoordinateCount(network: Network): number {
  const seen = new Set<string>();
  for (const feature of network.features)
    for (const c of feature.geometry.coordinates) seen.add(`${c[0]},${c[1]}`);
  return seen.size;
}
