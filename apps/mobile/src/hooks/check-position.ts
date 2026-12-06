import type { CheckLocation } from "@padvinder/contracts";
import type { DevicePosition, PositionState } from "./use-position";

export const CHECK_POSITION_MAX_AGE_MS = 30_000;
export const CHECK_POSITION_WAIT_MS = 5_000;

type PositionSource = {
  latest(): PositionState;
  waitForFix(timeoutMs: number): Promise<DevicePosition | null>;
};

const locationOf = ({ longitude, latitude, accuracyM }: DevicePosition): CheckLocation => ({
  longitude,
  latitude,
  accuracyM,
});

/**
 * The position for a check being saved: the latest fix when it is at most 30 s old, else the
 * next one within 5 s, else none. Never waits when the watch is not running.
 */
export async function takeCheckPosition(
  source: PositionSource,
  now: number,
): Promise<CheckLocation | null> {
  const state = source.latest();
  if (state.status === "showing" && now - state.position.at <= CHECK_POSITION_MAX_AGE_MS) {
    return locationOf(state.position);
  }
  if (state.status !== "showing" && state.status !== "waiting") return null;
  const next = await source.waitForFix(CHECK_POSITION_WAIT_MS);
  return next && locationOf(next);
}
