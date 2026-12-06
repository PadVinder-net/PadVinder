import type { Map as MapLibreMap } from "maplibre-gl";
import { afterEach, expect, test, vi } from "vitest";
import { MAP_SOURCE_IDS } from "./layers";
import { PULSE_MS, pulseDrain } from "./pulse";

afterEach(() => vi.unstubAllGlobals());

function fakeMap(hasSource = true) {
  return {
    getSource: vi.fn(() => (hasSource ? {} : undefined)),
    setFeatureState: vi.fn(),
    removeFeatureState: vi.fn(),
  };
}

/** Frames at the given moments, one per `requestAnimationFrame`. */
function frames(...moments: number[]) {
  const queue = [...moments];
  vi.stubGlobal("requestAnimationFrame", (step: FrameRequestCallback) => {
    const moment = queue.shift();
    if (moment !== undefined) step(moment);
    return 0;
  });
}

test("the drain's pulse rises to 1 halfway and is removed at the end", () => {
  const map = fakeMap();
  vi.spyOn(performance, "now").mockReturnValue(1000);
  frames(1000, 1000 + PULSE_MS / 2, 1000 + PULSE_MS);
  pulseDrain(map as unknown as MapLibreMap, "drain-1");
  const target = { source: MAP_SOURCE_IDS.drains, id: "drain-1" };
  const values = map.setFeatureState.mock.calls.map(
    ([, state]) => (state as { pulse: number }).pulse,
  );
  expect(values[0]).toBeCloseTo(0, 6);
  expect(values[1]).toBeCloseTo(1, 6);
  expect(map.setFeatureState).toHaveBeenCalledWith(target, expect.anything());
  expect(map.removeFeatureState).toHaveBeenCalledWith(target, "pulse");
});

test("a map without the drains' source does nothing", () => {
  const map = fakeMap(false);
  frames(0);
  pulseDrain(map as unknown as MapLibreMap, "drain-1");
  expect(map.setFeatureState).not.toHaveBeenCalled();
});
