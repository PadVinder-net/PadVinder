import { useEffect } from "react";

/**
 * The device feature "screen stays on". Holds the lock while `active` and the page is visible;
 * the browser drops it when the page hides, so it is asked for again on becoming visible.
 */
export function useWakeLock(active: boolean): void {
  useEffect(() => {
    if (!active || !navigator.wakeLock) return;
    let sentinel: WakeLockSentinel | null = null;
    let cancelled = false;
    let pending = false;

    const release = () => {
      const held = sentinel;
      sentinel = null;
      held?.release().catch(() => {});
    };
    const request = () => {
      if (sentinel !== null || pending || document.visibilityState !== "visible") return;
      pending = true;
      navigator.wakeLock
        .request("screen")
        .then((lock) => {
          if (cancelled || document.visibilityState !== "visible") lock.release().catch(() => {});
          else sentinel = lock;
        })
        .catch(() => {})
        .finally(() => {
          pending = false;
        });
    };
    const onVisibility = () => {
      if (document.visibilityState === "visible") request();
      else release();
    };

    request();
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      cancelled = true;
      document.removeEventListener("visibilitychange", onVisibility);
      release();
    };
  }, [active]);
}
