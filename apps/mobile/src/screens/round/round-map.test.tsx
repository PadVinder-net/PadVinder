import { render, screen } from "@testing-library/react";
import { beforeEach, expect, test, vi } from "vitest";
import { roundDetail, routeDrains } from "../../testing/round-fixtures";
import { stubFitBounds } from "../../testing/map-view-stub";
import type { PositionState } from "../../hooks/use-position";
import { RoundMap } from "./round-map";

vi.mock("@padvinder/ui/map", async () => {
  const { mapModuleWithStub } = await import("../../testing/map-view-stub");
  return mapModuleWithStub();
});

const [drain1, drain2] = routeDrains as [(typeof routeDrains)[0], (typeof routeDrains)[0]];
const off = { state: { status: "off" } satisfies PositionState, start: () => {} };
const person = { longitude: 6.9, latitude: 52.21, accuracyM: 8, at: 0 };
const here = {
  state: { status: "showing", position: person } satisfies PositionState,
  start: () => {},
};

let roundNumber = 0;
/** A new round per test: the map remembers its view per round. */
const freshDetail = () =>
  roundDetail({
    id: `01a3f1c0-5a10-7e01-8a01-0a1b2c3d4f${String(++roundNumber).padStart(2, "0")}`,
  });

beforeEach(() => stubFitBounds.mockReset());

test("opens on the route's box with a margin and stays on it", () => {
  render(<RoundMap detail={freshDetail()} nextDrainId={drain1.id} position={off} />);
  const map = screen.getByTestId("map-view-stub");
  const view = JSON.parse(map.dataset.view!) as { bounds: number[]; padding: number };
  expect(view.padding).toBe(0);
  expect(JSON.parse(map.dataset.confineTo!)).toEqual(view.bounds);
  expect(stubFitBounds).not.toHaveBeenCalled();
});

test("when the next drain changes, it moves to that drain and the person, no closer than 100 m", () => {
  const detail = freshDetail();
  const { rerender } = render(<RoundMap detail={detail} nextDrainId={drain1.id} position={here} />);
  rerender(<RoundMap detail={detail} nextDrainId={drain2.id} position={here} />);
  expect(stubFitBounds).toHaveBeenCalledTimes(1);
  const [bounds, options] = stubFitBounds.mock.calls[0]! as [number[], { maxZoom: number }];
  const [west, south, east, north] = bounds;
  for (const point of [drain2, person]) {
    expect(point.longitude).toBeGreaterThan(west!);
    expect(point.longitude).toBeLessThan(east!);
    expect(point.latitude).toBeGreaterThan(south!);
    expect(point.latitude).toBeLessThan(north!);
  }
  // The stub's map is 390 px wide: at that zoom the width shows 100 m.
  const metersPerPixel =
    (40075016.686 * Math.cos((drain2.latitude * Math.PI) / 180)) / (512 * 2 ** options.maxZoom);
  expect(390 * metersPerPixel).toBeCloseTo(100, 3);
});

test("opened again for the same round after a check, it moves to the new next drain", () => {
  const detail = freshDetail();
  const first = render(<RoundMap detail={detail} nextDrainId={drain1.id} position={here} />);
  first.unmount();
  render(<RoundMap detail={detail} nextDrainId={drain2.id} position={here} />);
  expect(stubFitBounds).toHaveBeenCalledTimes(1);
});
