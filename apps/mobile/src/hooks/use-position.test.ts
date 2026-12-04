import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { locationAllowed } from "./location-allowed";
import { POSITION_TIMEOUT_MS, usePosition } from "./use-position";

type Success = (position: GeolocationPosition) => void;
type Failure = (error: GeolocationPositionError) => void;

let onPosition: Success;
let onError: Failure;
let watchPosition: ReturnType<typeof vi.fn>;
let clearWatch: ReturnType<typeof vi.fn>;

function fix(longitude: number, latitude: number, accuracy: number, timestamp = 1000) {
  return { coords: { longitude, latitude, accuracy }, timestamp } as GeolocationPosition;
}

function failure(code: number) {
  return { code } as GeolocationPositionError;
}

function setVisibility(state: "hidden" | "visible") {
  Object.defineProperty(document, "visibilityState", { value: state, configurable: true });
}

beforeEach(() => {
  localStorage.clear();
  vi.useFakeTimers();
  watchPosition = vi.fn((success: Success, error: Failure) => {
    onPosition = success;
    onError = error;
    return 7;
  });
  clearWatch = vi.fn();
  Object.defineProperty(navigator, "geolocation", {
    value: { watchPosition, clearWatch },
    configurable: true,
  });
});

afterEach(() => {
  vi.useRealTimers();
  setVisibility("visible");
  Reflect.deleteProperty(navigator, "geolocation");
});

test("start asks once with high accuracy and shows the position", () => {
  const { result } = renderHook(() => usePosition());
  expect(result.current.state).toEqual({ status: "off" });
  act(() => result.current.start());
  expect(result.current.state).toEqual({ status: "waiting" });
  expect(watchPosition).toHaveBeenCalledTimes(1);
  expect(watchPosition).toHaveBeenCalledWith(expect.any(Function), expect.any(Function), {
    enableHighAccuracy: true,
    maximumAge: 0,
  });
  act(() => onPosition(fix(5.1, 52.2, 12)));
  expect(result.current.state).toEqual({
    status: "showing",
    position: { longitude: 5.1, latitude: 52.2, accuracyM: 12, at: 1000 },
  });
});

test("15 s after start without a position is unavailable, also with the prompt unanswered", () => {
  const { result } = renderHook(() => usePosition());
  act(() => result.current.start());
  act(() => vi.advanceTimersByTime(POSITION_TIMEOUT_MS - 1));
  expect(result.current.state).toEqual({ status: "waiting" });
  act(() => vi.advanceTimersByTime(1));
  expect(clearWatch).toHaveBeenCalledWith(7);
  expect(result.current.state).toEqual({ status: "unavailable" });
});

test("a position before 15 s stops the timer", () => {
  const { result } = renderHook(() => usePosition());
  act(() => result.current.start());
  act(() => onPosition(fix(5, 52, 10)));
  act(() => vi.advanceTimersByTime(POSITION_TIMEOUT_MS * 2));
  expect(result.current.state.status).toBe("showing");
  expect(clearWatch).not.toHaveBeenCalled();
});

test("a refusal ends the watch; the next start asks again", () => {
  const { result } = renderHook(() => usePosition());
  act(() => result.current.start());
  act(() => onError(failure(1)));
  expect(clearWatch).toHaveBeenCalledWith(7);
  expect(result.current.state).toEqual({ status: "denied" });
  act(() => vi.advanceTimersByTime(POSITION_TIMEOUT_MS * 2));
  expect(result.current.state).toEqual({ status: "denied" });
  act(() => result.current.start());
  expect(watchPosition).toHaveBeenCalledTimes(2);
  expect(result.current.state).toEqual({ status: "waiting" });
});

test.each([2, 3])("error %i before a position is unavailable", (code) => {
  const { result } = renderHook(() => usePosition());
  act(() => result.current.start());
  act(() => onError(failure(code)));
  expect(clearWatch).toHaveBeenCalledWith(7);
  expect(result.current.state).toEqual({ status: "unavailable" });
});

test.each([2, 3])("error %i after a position keeps the dot", (code) => {
  const { result } = renderHook(() => usePosition());
  act(() => result.current.start());
  act(() => onPosition(fix(5, 52, 10)));
  act(() => onError(failure(code)));
  expect(clearWatch).not.toHaveBeenCalled();
  expect(result.current.state.status).toBe("showing");
});

test("dismiss turns a message off", () => {
  const { result } = renderHook(() => usePosition());
  act(() => result.current.start());
  act(() => onError(failure(1)));
  act(() => result.current.dismiss());
  expect(result.current.state).toEqual({ status: "off" });
  act(() => result.current.start());
  act(() => vi.advanceTimersByTime(POSITION_TIMEOUT_MS));
  expect(result.current.state).toEqual({ status: "unavailable" });
  act(() => result.current.dismiss());
  expect(result.current.state).toEqual({ status: "off" });
});

test("dismiss leaves waiting and showing alone", () => {
  const { result } = renderHook(() => usePosition());
  act(() => result.current.start());
  act(() => result.current.dismiss());
  expect(result.current.state).toEqual({ status: "waiting" });
});

test("stop clears the watch and the timer", () => {
  const { result } = renderHook(() => usePosition());
  act(() => result.current.start());
  act(() => onPosition(fix(5, 52, 10)));
  act(() => result.current.stop());
  expect(clearWatch).toHaveBeenCalledWith(7);
  expect(result.current.state).toEqual({ status: "off" });
  act(() => result.current.start());
  act(() => result.current.stop());
  act(() => vi.advanceTimersByTime(POSITION_TIMEOUT_MS * 2));
  expect(result.current.state).toEqual({ status: "off" });
});

test("hidden page clears the watch", () => {
  const { result } = renderHook(() => usePosition());
  act(() => result.current.start());
  act(() => onPosition(fix(5, 52, 10)));
  setVisibility("hidden");
  act(() => {
    document.dispatchEvent(new Event("visibilitychange"));
  });
  expect(clearWatch).toHaveBeenCalledWith(7);
  expect(result.current.state).toEqual({ status: "off" });
});

test("a visible page does not stop the watch", () => {
  const { result } = renderHook(() => usePosition());
  act(() => result.current.start());
  act(() => {
    document.dispatchEvent(new Event("visibilitychange"));
  });
  expect(clearWatch).not.toHaveBeenCalled();
  expect(result.current.state).toEqual({ status: "waiting" });
});

test("pagehide clears the watch", () => {
  const { result } = renderHook(() => usePosition());
  act(() => result.current.start());
  act(() => {
    window.dispatchEvent(new Event("pagehide"));
  });
  expect(clearWatch).toHaveBeenCalledWith(7);
  expect(result.current.state).toEqual({ status: "off" });
});

test("unmount clears the watch and the timer", () => {
  const { result, unmount } = renderHook(() => usePosition());
  act(() => result.current.start());
  unmount();
  expect(clearWatch).toHaveBeenCalledWith(7);
  expect(vi.getTimerCount()).toBe(0);
});

test("without geolocation it is unavailable", () => {
  Reflect.deleteProperty(navigator, "geolocation");
  const { result } = renderHook(() => usePosition());
  act(() => result.current.start());
  expect(result.current.state).toEqual({ status: "unavailable" });
  expect(vi.getTimerCount()).toBe(0);
});

test("start while waiting or showing starts no second watch", () => {
  const { result } = renderHook(() => usePosition());
  act(() => result.current.start());
  act(() => result.current.start());
  expect(watchPosition).toHaveBeenCalledTimes(1);
  act(() => onPosition(fix(5, 52, 10)));
  act(() => result.current.start());
  expect(watchPosition).toHaveBeenCalledTimes(1);
  expect(result.current.state.status).toBe("showing");
});

test("the first fix marks location as allowed; a refusal forgets it", () => {
  const { result } = renderHook(() => usePosition());
  act(() => result.current.start());
  expect(locationAllowed()).toBe(false);
  act(() => onPosition(fix(5, 52, 10)));
  expect(locationAllowed()).toBe(true);
  act(() => onError(failure(1)));
  expect(locationAllowed()).toBe(false);
});

test("latest reads the newest state at once, also before a render", () => {
  const { result } = renderHook(() => usePosition());
  expect(result.current.latest()).toEqual({ status: "off" });
  act(() => result.current.start());
  expect(result.current.latest()).toEqual({ status: "waiting" });
  act(() => onPosition(fix(5, 52, 10, 4321)));
  expect(result.current.latest()).toEqual({
    status: "showing",
    position: { longitude: 5, latitude: 52, accuracyM: 10, at: 4321 },
  });
});

test("waitForFix gives the next fix, or null after the time", async () => {
  const { result } = renderHook(() => usePosition());
  act(() => result.current.start());
  let got: unknown = "pending";
  void result.current.waitForFix(5000).then((position) => (got = position));
  act(() => onPosition(fix(5, 52, 10, 77)));
  await act(async () => {});
  expect(got).toEqual({ longitude: 5, latitude: 52, accuracyM: 10, at: 77 });

  got = "pending";
  void result.current.waitForFix(5000).then((position) => (got = position));
  await act(async () => vi.advanceTimersByTime(4999));
  expect(got).toBe("pending");
  await act(async () => vi.advanceTimersByTime(1));
  expect(got).toBeNull();
});

test("pending waiters give null as soon as the watch ends", async () => {
  const { result } = renderHook(() => usePosition());
  act(() => result.current.start());
  const results: unknown[] = [];
  void result.current.waitForFix(5000).then((position) => results.push(position));
  act(() => onError(failure(1)));
  await act(async () => {});
  expect(results).toEqual([null]);

  act(() => result.current.start());
  void result.current.waitForFix(5000).then((position) => results.push(position));
  act(() => result.current.stop());
  await act(async () => {});
  expect(results).toEqual([null, null]);

  act(() => result.current.start());
  void result.current.waitForFix(5000).then((position) => results.push(position));
  act(() => onError(failure(2)));
  await act(async () => {});
  expect(results).toEqual([null, null, null]);
});
