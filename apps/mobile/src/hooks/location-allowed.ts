export const LOCATION_ALLOWED_KEY = "padvinder.location-allowed";

/** Whether this phone has given a position before and not been refused since. Storage that fails reads as not allowed. */
export function locationAllowed(): boolean {
  try {
    return localStorage.getItem(LOCATION_ALLOWED_KEY) === "1";
  } catch {
    return false;
  }
}

export function markLocationAllowed(): void {
  try {
    localStorage.setItem(LOCATION_ALLOWED_KEY, "1");
  } catch {
    // Without storage the watch starts at a tap again.
  }
}

export function forgetLocationAllowed(): void {
  try {
    localStorage.removeItem(LOCATION_ALLOWED_KEY);
  } catch {
    // Nothing stored that could be wrong.
  }
}
