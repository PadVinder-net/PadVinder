import type { LineString } from "@padvinder/contracts";

// Meters per degree of latitude and, at the equator, of longitude: close enough for made-up lines.
const METERS_PER_DEGREE = 111_195;

/**
 * A line through the positions in the given order, extended by `padM` meters (default 20) at both
 * ends along its first and last direction. For tests that need a made-up line without a street
 * network.
 */
export function buildTestLine(
  positions: readonly { longitude: number; latitude: number }[],
  options: { padM?: number } = {},
): LineString {
  if (positions.length < 2) throw new Error("A test line needs at least two positions");
  const padM = options.padM ?? 20;
  const coordinates = positions.map((p) => [p.longitude, p.latitude] as [number, number]);
  const extend = (from: [number, number], to: [number, number]): [number, number] => {
    // Continue past `to`, in the direction from `from` to `to`, in local meters.
    const scale = Math.cos((to[1] * Math.PI) / 180);
    const dx = (to[0] - from[0]) * scale * METERS_PER_DEGREE;
    const dy = (to[1] - from[1]) * METERS_PER_DEGREE;
    const length = Math.hypot(dx, dy);
    if (length === 0) return to;
    return [
      to[0] + ((dx / length) * padM) / (scale * METERS_PER_DEGREE),
      to[1] + ((dy / length) * padM) / METERS_PER_DEGREE,
    ];
  };
  const start = extend(coordinates[1]!, coordinates[0]!);
  const end = extend(coordinates.at(-2)!, coordinates.at(-1)!);
  return { type: "LineString", coordinates: [start, ...coordinates, end] };
}
