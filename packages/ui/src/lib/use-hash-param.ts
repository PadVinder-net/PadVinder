import { useCallback, useSyncExternalStore } from "react";

// `replaceState` fires neither `hashchange` nor `popstate`, so a write tells the other hooks itself.
const listeners = new Set<() => void>();

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  window.addEventListener("hashchange", listener);
  window.addEventListener("popstate", listener);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("hashchange", listener);
    window.removeEventListener("popstate", listener);
  };
}

function hashParams(): URLSearchParams {
  return new URLSearchParams(window.location.hash.slice(1));
}

function readParam(key: string): string | null {
  return hashParams().get(key);
}

function writeParam(key: string, value: string | null): void {
  const params = hashParams();
  if (value === null) params.delete(key);
  else params.set(key, value);
  const hash = params.toString();
  const { pathname, search } = window.location;
  // Keeps `history.state`: React Router stores its index there.
  window.history.replaceState(
    window.history.state,
    "",
    `${pathname}${search}${hash ? `#${hash}` : ""}`,
  );
  for (const listener of listeners) listener();
}

/**
 * One key of the URL hash (`#email=noor%40example.test&step=code`) as React state. The hash, not
 * the query, because the browser never sends it to the server. The setter replaces the history
 * entry instead of adding one, changes only its own key, and with `null` removes it. The whole hash
 * is a parameter list: no plain anchors ("State in the URL hash" in docs/agents/frontend.md).
 */
export function useHashParam(key: string): [string | null, (next: string | null) => void] {
  const value = useSyncExternalStore(
    subscribe,
    () => readParam(key),
    () => null,
  );
  const setValue = useCallback((next: string | null) => writeParam(key, next), [key]);
  return [value, setValue];
}
