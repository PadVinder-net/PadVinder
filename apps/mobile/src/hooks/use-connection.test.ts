import { act, renderHook } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import { useConnection } from "./use-connection";

afterEach(() => {
  vi.restoreAllMocks();
  window.dispatchEvent(new Event("online"));
});

test("online by default", () => {
  const { result } = renderHook(() => useConnection());
  expect(result.current.online).toBe(true);
});

test("offline while the browser says it is offline", () => {
  const onLine = vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
  const { result } = renderHook(() => useConnection());
  expect(result.current.online).toBe(false);
  onLine.mockReturnValue(true);
  act(() => window.dispatchEvent(new Event("online")));
  expect(result.current.online).toBe(true);
});

test("offline after a request failed on the network, for every user of the hook", () => {
  const first = renderHook(() => useConnection());
  const second = renderHook(() => useConnection());
  act(() => first.result.current.reportNetwork(false));
  expect(first.result.current.online).toBe(false);
  expect(second.result.current.online).toBe(false);
  act(() => first.result.current.reportNetwork(true));
  expect(second.result.current.online).toBe(true);
});

test("the online event clears a reported failure and is passed on", () => {
  const onBackOnline = vi.fn();
  const { result } = renderHook(() => useConnection({ onBackOnline }));
  act(() => result.current.reportNetwork(false));
  act(() => window.dispatchEvent(new Event("online")));
  expect(result.current.online).toBe(true);
  expect(onBackOnline).toHaveBeenCalledOnce();
});
