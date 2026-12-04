import { toast } from "sonner";
import { Toaster as SonnerToaster } from "./ui/sonner";

// Above the mobile app's tab bar: 3.5rem plus the safe area, and a little room.
const aboveTabBar = { bottom: "calc(4rem + env(safe-area-inset-bottom))" };

/**
 * Render once per app; `showToast` shows its messages. Sonner names its region "Notifications"
 * unless told otherwise, and a screen reader reads that name aloud. Sonner uses `mobileOffset`
 * instead of `offset` on a narrow screen, so the app sets both.
 */
export function Toaster({ placement = "corner" }: { placement?: "corner" | "app" }) {
  return (
    <SonnerToaster
      position={placement === "app" ? "bottom-center" : "bottom-right"}
      {...(placement === "app" ? { offset: aboveTabBar, mobileOffset: aboveTabBar } : {})}
      containerAriaLabel="Meldingen"
      toastOptions={{ style: { fontSize: "1rem" } }}
    />
  );
}

/** A short message in Dutch that disappears by itself. */
export function showToast(message: string): void {
  toast(message);
}

/**
 * Dismisses every toast. Sonner keeps toasts in a module-wide list and shows them again in the
 * next Toaster that mounts, so tests call this between tests to start clean.
 */
export function dismissAllToasts(): void {
  toast.dismiss();
}
