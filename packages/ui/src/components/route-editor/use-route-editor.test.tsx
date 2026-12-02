import { MAX_TRANSECT_LENGTH_M } from "@padvinder/contracts";
import { act, renderHook } from "@testing-library/react";
import type { Position } from "geojson";
import { expect, test } from "vitest";
import type { StreetNetwork } from "@padvinder/contracts";
import type { MapPosition } from "../map/map-types";
import { NETWORK_POINTS, routeEditorTestNetwork } from "./route-editor-fixtures";
import { useRouteEditor } from "./use-route-editor";

const { A, B, C, F } = NETWORK_POINTS;
const at = (p: Position): MapPosition => ({ longitude: p[0]!, latitude: p[1]! });
type Input = { network: StreetNetwork | undefined };

test("is loading without a network, ready with one, and ignores clicks before", () => {
  const { result, rerender } = renderHook((input: Input) => useRouteEditor(input), {
    initialProps: { network: undefined } as Input,
  });
  expect(result.current.status).toBe("loading");
  act(() => result.current.addPoint(at(A), 1));
  expect(result.current.waypoints).toEqual([]);
  expect(result.current.canUndo).toBe(false);

  rerender({ network: routeEditorTestNetwork });
  expect(result.current.status).toBe("ready");
  act(() => result.current.addPoint(at(A), 1));
  act(() => result.current.addPoint(at(F), 1));
  expect(result.current.waypoints).toEqual([A, F]);
  expect(result.current.line[0]).toEqual(A);
  expect(result.current.line.at(-1)).toEqual(F);
  expect(result.current.line.map((p) => p.join(","))).toContain(C.join(","));
  expect(result.current.canUndo).toBe(true);

  act(() => result.current.undo());
  expect(result.current.waypoints).toEqual([A]);
  expect(result.current.line).toEqual([]);
});

test("starts from the saved line at once, before the network has loaded", () => {
  const saved = { waypoints: [A, C], line: [A, B, C] };
  const { result, rerender } = renderHook((input: Input) => useRouteEditor({ ...input, saved }), {
    initialProps: { network: undefined } as Input,
  });
  expect(result.current.status).toBe("loading");
  expect(result.current.waypoints).toEqual([A, C]);
  expect(result.current.line).toEqual([A, B, C]);
  expect(result.current.canUndo).toBe(true);

  // A new network does not route the saved line again.
  rerender({ network: routeEditorTestNetwork });
  expect(result.current.line).toEqual([A, B, C]);
  act(() => result.current.undo());
  expect(result.current.waypoints).toEqual([A]);
});

test("rebuilds from the waypoints when the saved line does not split at them", () => {
  const saved = { waypoints: [A, F], line: [A, B] };
  const { result, rerender } = renderHook((input: Input) => useRouteEditor({ ...input, saved }), {
    initialProps: { network: undefined } as Input,
  });
  expect(result.current.waypoints).toEqual([]);
  rerender({ network: routeEditorTestNetwork });
  expect(result.current.waypoints).toEqual([A, F]);
  expect(result.current.line.at(-1)).toEqual(F);
});

test("previews the next leg at the pointer, and clears it on leaving, a click, undo and start over", () => {
  const { result } = renderHook(() => useRouteEditor({ network: routeEditorTestNetwork }));
  act(() => result.current.previewAt(at(F), 1));
  expect(result.current.preview).toBeNull();
  act(() => result.current.addPoint(at(A), 1));
  act(() => result.current.previewAt(at(F), 1));
  expect(result.current.preview?.[0]).toEqual(A);
  expect(result.current.preview?.at(-1)).toEqual(F);
  expect(result.current.preview?.map((p) => p.join(","))).toContain(C.join(","));
  expect(result.current.waypoints).toEqual([A]);
  act(() => result.current.previewAt(null, 1));
  expect(result.current.preview).toBeNull();

  act(() => result.current.previewAt(at(F), 1));
  act(() => result.current.addPoint(at(F), 1));
  expect(result.current.preview).toBeNull();
  act(() => result.current.previewAt(at(A), 1));
  act(() => result.current.undo());
  expect(result.current.preview).toBeNull();
  act(() => result.current.previewAt(at(F), 1));
  act(() => result.current.startOver());
  expect(result.current.preview).toBeNull();
});

test("startOver empties the line", () => {
  const saved = { waypoints: [A, C], line: [A, B, C] };
  const { result } = renderHook(() => useRouteEditor({ network: routeEditorTestNetwork, saved }));
  act(() => result.current.startOver());
  expect(result.current.waypoints).toEqual([]);
  expect(result.current.line).toEqual([]);
  expect(result.current.canUndo).toBe(false);
});

test("says which limit refused the last click, until a click is accepted, undo or start over", () => {
  const { result } = renderHook(() => useRouteEditor({ network: routeEditorTestNetwork }));
  const far: MapPosition = {
    longitude: A[0],
    latitude: A[1] + (MAX_TRANSECT_LENGTH_M + 100) / 111_250,
  };
  act(() => result.current.addPoint(at(A), 1));
  act(() => result.current.addPoint(far, 1));
  expect(result.current.limit).toBe("length");
  expect(result.current.waypoints).toEqual([A]);

  act(() => result.current.addPoint(at(C), 1));
  expect(result.current.limit).toBeNull();

  act(() => result.current.addPoint(far, 1));
  expect(result.current.limit).toBe("length");
  act(() => result.current.undo());
  expect(result.current.limit).toBeNull();

  act(() => result.current.addPoint(far, 1));
  expect(result.current.limit).toBe("length");
  act(() => result.current.startOver());
  expect(result.current.limit).toBeNull();
});

test("snaps within 15 pixels at the click's zoom", () => {
  const { result } = renderHook(() => useRouteEditor({ network: routeEditorTestNetwork }));
  // 20 m north of A: beyond 15 px at 1 m per pixel, within at 2 m per pixel.
  const click: MapPosition = { longitude: A[0], latitude: A[1] + 20 / 111_250 };
  act(() => result.current.addPoint(click, 1));
  expect(result.current.waypoints).toEqual([[click.longitude, click.latitude]]);
  act(() => result.current.startOver());
  act(() => result.current.addPoint(click, 2));
  expect(result.current.waypoints).toEqual([A]);
});
