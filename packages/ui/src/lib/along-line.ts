import { ALONG_TRANSECT_M } from "@padvinder/contracts";
import type { Position } from "geojson";
import type { MapPosition } from "../components/map/map-types";

/** How much stricter than the server the browser is, so a drain it calls along is along for PostGIS too. */
export const ALONG_BROWSER_MARGIN_M = 0.05;

// The local projection (cheap-ruler's WGS84 factors): meters per degree at latitude `lat`.
const RE = 6378.137,
  FE = 1 / 298.257223563,
  E2 = FE * (2 - FE),
  RAD = Math.PI / 180;

function metersPerDegree(lat: number): { kx: number; ky: number } {
  const m = RAD * RE * 1000;
  const cos = Math.cos(lat * RAD);
  const w2 = 1 / (1 - E2 * (1 - cos * cos));
  const w = Math.sqrt(w2);
  return { kx: m * w * cos, ky: m * w * w2 * (1 - E2) };
}

export function distanceM(a: Position, b: Position): number {
  const { kx, ky } = metersPerDegree((a[1]! + b[1]!) / 2);
  return Math.hypot((a[0]! - b[0]!) * kx, (a[1]! - b[1]!) * ky);
}

export function lineLengthM(line: readonly Position[]): number {
  let total = 0;
  for (let i = 1; i < line.length; i++) total += distanceM(line[i - 1]!, line[i]!);
  return total;
}

/** The shortest distance in meters from the point to any edge of the line. */
export function distanceToLineM(point: MapPosition, line: readonly Position[]): number {
  if (line.length === 0) return Number.POSITIVE_INFINITY;
  const { kx, ky } = metersPerDegree(point.latitude);
  const toXY = (p: Position): [number, number] => [
    (p[0]! - point.longitude) * kx,
    (p[1]! - point.latitude) * ky,
  ];
  if (line.length === 1) return Math.hypot(...toXY(line[0]!));
  let best = Number.POSITIVE_INFINITY;
  for (let i = 1; i < line.length; i++) {
    const [ax, ay] = toXY(line[i - 1]!);
    const [bx, by] = toXY(line[i]!);
    const dx = bx - ax;
    const dy = by - ay;
    const lengthSquared = dx * dx + dy * dy;
    const t =
      lengthSquared === 0 ? 0 : Math.max(0, Math.min(1, -(ax * dx + ay * dy) / lengthSquared));
    best = Math.min(best, Math.hypot(ax + t * dx, ay + t * dy));
  }
  return best;
}

/**
 * As `ST_LineLocatePoint` on geometry: planar, in degrees; the first closest edge on a tie,
 * the projection clamped to the edge, as a fraction of the line's planar length.
 */
export function locateOnLine(point: MapPosition, line: readonly Position[]): number {
  let total = 0;
  const lengths: number[] = [];
  for (let i = 1; i < line.length; i++) {
    const length = Math.hypot(line[i]![0]! - line[i - 1]![0]!, line[i]![1]! - line[i - 1]![1]!);
    lengths.push(length);
    total += length;
  }
  if (total === 0) return 0;
  let bestDistance = Number.POSITIVE_INFINITY;
  let bestAlong = 0;
  let before = 0;
  for (let i = 1; i < line.length; i++) {
    const [ax, ay] = [line[i - 1]![0]!, line[i - 1]![1]!];
    const dx = line[i]![0]! - ax;
    const dy = line[i]![1]! - ay;
    const lengthSquared = dx * dx + dy * dy;
    const t =
      lengthSquared === 0
        ? 0
        : Math.max(
            0,
            Math.min(1, ((point.longitude - ax) * dx + (point.latitude - ay) * dy) / lengthSquared),
          );
    const distance = Math.hypot(ax + t * dx - point.longitude, ay + t * dy - point.latitude);
    if (distance < bestDistance) {
      bestDistance = distance;
      bestAlong = before + t * lengths[i - 1]!;
    }
    before += lengths[i - 1]!;
  }
  return bestAlong / total;
}

export function isAlongLine(point: MapPosition, line: readonly Position[]): boolean {
  return (
    line.length >= 2 && distanceToLineM(point, line) <= ALONG_TRANSECT_M - ALONG_BROWSER_MARGIN_M
  );
}
