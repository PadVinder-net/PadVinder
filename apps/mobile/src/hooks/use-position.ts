import { useCallback, useEffect, useRef, useState } from "react";
import { forgetLocationAllowed, markLocationAllowed } from "./location-allowed";

export type DevicePosition = {
  longitude: number;
  latitude: number;
  accuracyM: number;
  /** When the device took the fix (`fix.timestamp`), in ms since the epoch. */
  at: number;
};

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
 * The device feature "position". The watch starts by a tap, or by itself on mount once location
 * was allowed (`padvinder.location-allowed`). The position is kept in this state only and never
 * logged; it is stored only with a saved check. The watch runs only while the page is visible and
 * the hook is mounted.
 * It never calls `navigator.permissions.query`, which cannot be trusted on an iPhone.
 */
export function usePosition() {
  const [state, setPublicState] = useState<PositionState>({ status: "off" });
  const latestState = useRef<PositionState>({ status: "off" });
  const waiters = useRef(new Set<(position: DevicePosition | null) => void>());
  const setState = useCallback((next: PositionState) => {
    latestState.current = next;
    setPublicState(next);
  }, []);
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
    for (const resolve of waiters.current) resolve(null);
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
        if (!hasPosition.current) markLocationAllowed();
        hasPosition.current = true;
        clearTimer();
        const position = {
          longitude: fix.coords.longitude,
          latitude: fix.coords.latitude,
          accuracyM: fix.coords.accuracy,
          at: fix.timestamp,
        };
        setState({ status: "showing", position });
        for (const resolve of waiters.current) resolve(position);
      },
      (error) => {
        if (error.code === PERMISSION_DENIED) {
          clearWatch();
          forgetLocationAllowed();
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
  }, [clearTimer, clearWatch, setState]);

  const stop = useCallback(() => {
    clearWatch();
    setState({ status: "off" });
  }, [clearWatch, setState]);

  const dismiss = useCallback(() => {
    const current = latestState.current;
    if (current.status === "denied" || current.status === "unavailable") {
      setState({ status: "off" });
    }
  }, [setState]);

  const latest = useCallback(() => latestState.current, []);

  const waitForFix = useCallback(
    (timeoutMs: number) =>
      new Promise<DevicePosition | null>((resolve) => {
        const done = (position: DevicePosition | null) => {
          clearTimeout(giveUp);
          waiters.current.delete(done);
          resolve(position);
        };
        const giveUp = setTimeout(() => done(null), timeoutMs);
        waiters.current.add(done);
      }),
    [],
  );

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

  return { state, start, stop, dismiss, latest, waitForFix };
}
