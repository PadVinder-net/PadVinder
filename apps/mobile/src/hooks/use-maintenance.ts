import { useSyncExternalStore } from "react";

// One state for the whole app: any answer from the server, wherever it came from, sets or clears it.
let maintenance = false;
const listeners = new Set<() => void>();

/**
 * Records an answer that reached the server's side. Only a 503 with the code `maintenance` counts:
 * a plain 503, such as the host's proxy error, does not.
 */
export function reportServerAnswer(status: number, code: string | null): void {
  const next = status === 503 && code === "maintenance";
  if (next === maintenance) return;
  maintenance = next;
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

const isMaintenance = () => maintenance;

/** True while the last answer from the server said the site is in maintenance. */
export function useMaintenance(): boolean {
  return useSyncExternalStore(subscribe, isMaintenance, () => false);
}
