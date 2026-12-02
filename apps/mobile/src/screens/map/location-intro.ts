const KEY = "padvinder.location-intro-shown";

/** Whether this phone has seen the sheet before the location prompt. Storage that fails reads as not shown. */
export function locationIntroShown(): boolean {
  try {
    return localStorage.getItem(KEY) === "1";
  } catch {
    return false;
  }
}

export function markLocationIntroShown(): void {
  try {
    localStorage.setItem(KEY, "1");
  } catch {
    // Without storage the sheet shows again at the next tap.
  }
}
