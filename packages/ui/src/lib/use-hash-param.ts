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

/**
 * The hash as a parameter list, or `null` when it is something else, such as a plain anchor
 * (`#section`): every part must be `key=value`. An empty hash is an empty list.
 */
function hashParams(): URLSearchParams | null {
  const hash = window.location.hash.slice(1);
  if (hash.split("&").some((part) => part !== "" && !part.includes("="))) return null;
  return new URLSearchParams(hash);
}

function readParam(key: string): string | null {
  return hashParams()?.get(key) ?? null;
}

function writeParam(key: string, value: string | null): void {
  const params = hashParams();
  // A plain anchor belongs to someone else (a link to a section): leave it alone rather than
  // throw, since the setter runs in event handlers such as a keystroke.
  if (!params) return;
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
 * entry instead of adding one, changes only its own key, and with `null` removes it; on a hash
 * that is not a parameter list it does nothing. Anything here shows in the address bar, history
 * and bookmarks.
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
