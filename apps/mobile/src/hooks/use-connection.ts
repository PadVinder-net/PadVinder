import { useEffect, useRef, useSyncExternalStore } from "react";

// One state for the whole app, so every screen sees a failure that the queue reported.
let networkFailed = false;
const listeners = new Set<() => void>();

function notify() {
  for (const listener of listeners) listener();
}

function reportNetwork(ok: boolean): void {
  if (networkFailed === !ok) return;
  networkFailed = !ok;
  notify();
}

// Registered before any `onBackOnline`, so the failure is cleared before they run.
if (typeof window !== "undefined") {
  window.addEventListener("online", () => {
    networkFailed = false;
    notify();
  });
  window.addEventListener("offline", notify);
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

const isOnline = () => navigator.onLine && !networkFailed;

/**
 * The device feature "connection". Offline while the browser says so, or after a request failed
 * on the network until one succeeds or the browser reports `online`; that event is passed on to
 * `onBackOnline`.
 */
export function useConnection(options: { onBackOnline?(): void } = {}): {
  online: boolean;
  reportNetwork(ok: boolean): void;
} {
  const online = useSyncExternalStore(subscribe, isOnline, () => true);
  const onBackOnline = useRef(options.onBackOnline);
  onBackOnline.current = options.onBackOnline;
  useEffect(() => {
    const listener = () => onBackOnline.current?.();
    window.addEventListener("online", listener);
    return () => window.removeEventListener("online", listener);
  }, []);
  return { online, reportNetwork };
}
