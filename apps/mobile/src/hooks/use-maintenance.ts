import { getVersion } from "@padvinder/api-client";
import { useEffect, useSyncExternalStore } from "react";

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

export const MAINTENANCE_RECHECK_MS = 30_000;

/**
 * While in maintenance, asks the server again every 30 seconds, so "Onderhoud" also goes away when
 * nothing else would send a request. The answer reaches the state through the client's response
 * interceptor. Mount it once.
 */
export function useMaintenanceRecheck(maintenance: boolean): void {
  useEffect(() => {
    if (!maintenance) return;
    const timer = setInterval(() => void getVersion().catch(() => {}), MAINTENANCE_RECHECK_MS);
    return () => clearInterval(timer);
  }, [maintenance]);
}
