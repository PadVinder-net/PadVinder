import { expect, test, vi } from "vitest";
import { CHECK_POSITION_WAIT_MS, takeCheckPosition } from "./check-position";
import type { DevicePosition, PositionState } from "./use-position";

const NOW = 1_000_000;
const at = (ageMs: number): DevicePosition => ({
  longitude: 6.9,
  latitude: 52.2,
  accuracyM: 8,
  at: NOW - ageMs,
});
const source = (state: PositionState, next: DevicePosition | null = null) => ({
  latest: () => state,
  waitForFix: vi.fn(() => Promise.resolve(next)),
});

test("a 10 s old fix is taken at once, without its time", async () => {
  const s = source({ status: "showing", position: at(10_000) });
  expect(await takeCheckPosition(s, NOW)).toEqual({ longitude: 6.9, latitude: 52.2, accuracyM: 8 });
  expect(s.waitForFix).not.toHaveBeenCalled();
});

test("a 40 s old fix waits for a new one", async () => {
  const s = source({ status: "showing", position: at(40_000) }, { ...at(0), longitude: 7 });
  expect(await takeCheckPosition(s, NOW)).toEqual({ longitude: 7, latitude: 52.2, accuracyM: 8 });
  expect(s.waitForFix).toHaveBeenCalledWith(CHECK_POSITION_WAIT_MS);
});

test("no new fix gives null", async () => {
  expect(
    await takeCheckPosition(source({ status: "showing", position: at(40_000) }), NOW),
  ).toBeNull();
  expect(await takeCheckPosition(source({ status: "waiting" }), NOW)).toBeNull();
});

test.each(["off", "denied", "unavailable"] as const)(
  "watch %s gives null without waiting",
  async (status) => {
    const s = source({ status }, at(0));
    expect(await takeCheckPosition(s, NOW)).toBeNull();
    expect(s.waitForFix).not.toHaveBeenCalled();
  },
);
