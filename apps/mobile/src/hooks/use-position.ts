import { useCallback, useEffect, useRef, useState } from "react";

export type DevicePosition = { longitude: number; latitude: number; accuracyM: number };

export type PositionState =
  | { status: "off" }
  | { status: "waiting" }
  | { status: "showing"; position: DevicePosition }
  | { status: "denied" }
  | { status: "unavailable" };

/**
 * Our own timer, started by `start()` (the tap that asks), so a prompt that is left unanswered
 * also ends in a message. The browser's `timeout` option would only start after the answer.
 */
export const POSITION_TIMEOUT_MS = 15_000;

const PERMISSION_DENIED = 1;

/**
 * The device feature "position". The position lives in this state and nowhere else: it is never
 * logged, stored or sent. The watch runs only while the page is visible and the hook is mounted.
 * It never calls `navigator.permissions.query`, which cannot be trusted on an iPhone.
 */
export function usePosition() {
  const [state, setState] = useState<PositionState>({ status: "off" });
  const watchId = useRef<number | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const hasPosition = useRef(false);

  const clearTimer = useCallback(() => {
    if (timer.current !== null) {
      clearTimeout(timer.current);
      timer.current = null;
    }
  }, []);

  const clearWatch = useCallback(() => {
    clearTimer();
    if (watchId.current !== null) {
      navigator.geolocation?.clearWatch(watchId.current);
      watchId.current = null;
    }
    hasPosition.current = false;
  }, [clearTimer]);

  const start = useCallback(() => {
    if (watchId.current !== null) return;
    if (!navigator.geolocation) {
      setState({ status: "unavailable" });
      return;
    }
    hasPosition.current = false;
    setState({ status: "waiting" });
    watchId.current = navigator.geolocation.watchPosition(
      (fix) => {
        hasPosition.current = true;
        clearTimer();
        setState({
          status: "showing",
          position: {
            longitude: fix.coords.longitude,
            latitude: fix.coords.latitude,
            accuracyM: fix.coords.accuracy,
          },
        });
      },
      (error) => {
        if (error.code === PERMISSION_DENIED) {
          clearWatch();
          setState({ status: "denied" });
        } else if (!hasPosition.current) {
          clearWatch();
          setState({ status: "unavailable" });
        }
      },
      { enableHighAccuracy: true, maximumAge: 0 },
    );
    timer.current = setTimeout(() => {
      clearWatch();
      setState({ status: "unavailable" });
    }, POSITION_TIMEOUT_MS);
  }, [clearTimer, clearWatch]);

  const stop = useCallback(() => {
    clearWatch();
    setState({ status: "off" });
  }, [clearWatch]);

  const dismiss = useCallback(() => {
    setState((current) =>
      current.status === "denied" || current.status === "unavailable" ? { status: "off" } : current,
    );
  }, []);

  useEffect(() => {
    const onVisibility = () => {
      if (document.visibilityState === "hidden") stop();
    };
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("pagehide", stop);
    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("pagehide", stop);
      clearWatch();
    };
  }, [stop, clearWatch]);

  return { state, start, stop, dismiss };
}
