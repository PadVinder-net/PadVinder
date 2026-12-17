import { act, renderHook } from "@testing-library/react";
import { afterEach, expect, test } from "vitest";
import { reportServerAnswer, useMaintenance } from "./use-maintenance";

afterEach(() => reportServerAnswer(200, null));

test("a maintenance answer sets it", () => {
  const { result } = renderHook(() => useMaintenance());
  expect(result.current).toBe(false);
  act(() => reportServerAnswer(503, "maintenance"));
  expect(result.current).toBe(true);
});

test("any other answer clears it", () => {
  const { result } = renderHook(() => useMaintenance());
  act(() => reportServerAnswer(503, "maintenance"));
  act(() => reportServerAnswer(409, "conflict"));
  expect(result.current).toBe(false);
});

test("plain 503 is not maintenance", () => {
  const { result } = renderHook(() => useMaintenance());
  act(() => reportServerAnswer(503, null));
  expect(result.current).toBe(false);
});
