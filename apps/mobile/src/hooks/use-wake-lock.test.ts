import { renderHook } from "@testing-library/react";
import { act } from "react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { useWakeLock } from "./use-wake-lock";

let release: ReturnType<typeof vi.fn>;
let request: ReturnType<typeof vi.fn>;

function setVisibility(state: "hidden" | "visible") {
  Object.defineProperty(document, "visibilityState", { value: state, configurable: true });
  document.dispatchEvent(new Event("visibilitychange"));
}

beforeEach(() => {
  release = vi.fn(() => Promise.resolve());
  request = vi.fn(() => Promise.resolve({ release }));
  Object.defineProperty(navigator, "wakeLock", { value: { request }, configurable: true });
});

afterEach(() => {
  Reflect.deleteProperty(navigator, "wakeLock");
  Object.defineProperty(document, "visibilityState", { value: "visible", configurable: true });
});

const flush = () => act(async () => {});

test("requests the lock while active, releases it on hide and asks again on show", async () => {
  renderHook(() => useWakeLock(true));
  await flush();
  expect(request).toHaveBeenCalledWith("screen");
  expect(request).toHaveBeenCalledTimes(1);
  act(() => setVisibility("hidden"));
  expect(release).toHaveBeenCalledTimes(1);
  act(() => setVisibility("visible"));
  await flush();
  expect(request).toHaveBeenCalledTimes(2);
});

test("does not request while inactive; releases when it turns inactive or unmounts", async () => {
  const { rerender, unmount } = renderHook(({ active }) => useWakeLock(active), {
    initialProps: { active: false },
  });
  await flush();
  expect(request).not.toHaveBeenCalled();
  rerender({ active: true });
  await flush();
  expect(request).toHaveBeenCalledTimes(1);
  rerender({ active: false });
  expect(release).toHaveBeenCalledTimes(1);
  rerender({ active: true });
  await flush();
  unmount();
  expect(release).toHaveBeenCalledTimes(2);
});

test("does nothing without navigator.wakeLock, and ignores a rejected request", async () => {
  Reflect.deleteProperty(navigator, "wakeLock");
  expect(() => renderHook(() => useWakeLock(true))).not.toThrow();
  const rejecting = vi.fn(() => Promise.reject(new Error("no")));
  Object.defineProperty(navigator, "wakeLock", {
    value: { request: rejecting },
    configurable: true,
  });
  renderHook(() => useWakeLock(true));
  await flush();
  expect(rejecting).toHaveBeenCalledTimes(1);
});

test("hiding and showing while the first request is pending holds one lock", async () => {
  let grant!: (lock: { release: () => Promise<void> }) => void;
  request.mockImplementationOnce(() => new Promise((resolve) => (grant = resolve)));
  renderHook(() => useWakeLock(true));
  act(() => setVisibility("hidden"));
  act(() => setVisibility("visible"));
  expect(request).toHaveBeenCalledTimes(1);
  grant({ release: release as () => Promise<void> });
  await flush();
  expect(request).toHaveBeenCalledTimes(1);
  expect(release).not.toHaveBeenCalled();
});
