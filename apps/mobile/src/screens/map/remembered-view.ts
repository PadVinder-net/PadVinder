import type { MapBounds } from "@padvinder/ui/map";

export type RememberedView = { longitude: number; latitude: number; zoom: number };

const KEY_PREFIX = "padvinder.map-view.";
const METERS_PER_DEGREE = 111_195;

export function widenBounds(bounds: MapBounds, meters: number): MapBounds {
  const [west, south, east, north] = bounds;
  const latitudeDegrees = meters / METERS_PER_DEGREE;
  const middle = ((south + north) / 2) * (Math.PI / 180);
  const longitudeDegrees = latitudeDegrees / Math.cos(middle);
  return [
    west - longitudeDegrees,
    south - latitudeDegrees,
    east + longitudeDegrees,
    north + latitudeDegrees,
  ];
}

function isView(value: unknown): value is RememberedView {
  if (typeof value !== "object" || value === null) return false;
  const { longitude, latitude, zoom } = value as Record<string, unknown>;
  return [longitude, latitude, zoom].every((n) => typeof n === "number" && Number.isFinite(n));
}

/** The last view of this account, when its center lies within 5 km of the drains. */
export function readRememberedView(userId: string, drainBounds: MapBounds): RememberedView | null {
  try {
    const raw = localStorage.getItem(KEY_PREFIX + userId);
    if (raw === null) return null;
    const value: unknown = JSON.parse(raw);
    if (!isView(value)) return null;
    const [west, south, east, north] = widenBounds(drainBounds, 5_000);
    const inside =
      value.longitude >= west &&
      value.longitude <= east &&
      value.latitude >= south &&
      value.latitude <= north;
    return inside ? value : null;
  } catch {
    return null;
  }
}

export function writeRememberedView(userId: string, view: RememberedView): void {
  try {
    localStorage.setItem(KEY_PREFIX + userId, JSON.stringify(view));
  } catch {
    // Storage is a convenience: without it the map opens at the drains.
  }
}

export function forgetRememberedViews(): void {
  try {
    const keys: string[] = [];
    for (let index = 0; index < localStorage.length; index += 1) {
      const key = localStorage.key(index);
      if (key?.startsWith(KEY_PREFIX)) keys.push(key);
    }
    for (const key of keys) localStorage.removeItem(key);
  } catch {
    // Nothing to forget when storage is unavailable.
  }
}
