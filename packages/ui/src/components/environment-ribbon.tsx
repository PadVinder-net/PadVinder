import type { VersionResponse } from "@padvinder/contracts";

export type EnvironmentRibbonProps = {
  /** From `GET /api/version`; leave out while it loads. */
  environment?: VersionResponse["environment"];
  /**
   * A 20×20 px purple corner instead of the lettered ribbon, for the phone app, where the ribbon
   * covered buttons in the header. "STAGING" stays for screen readers.
   */
  compact?: boolean;
};

/**
 * A purple ribbon across the top-right corner of the window on staging, so nobody mistakes it for
 * production. Fixed, so it stays while the page scrolls; it lets taps through to what lies under it.
 * Production and development show nothing.
 */
export function EnvironmentRibbon({ environment, compact = false }: EnvironmentRibbonProps) {
  if (environment !== "staging") return null;
  if (compact) {
    return (
      <div
        title="STAGING"
        className="pointer-events-none fixed top-0 right-0 z-[1000] size-5 bg-purple-700 [clip-path:polygon(0_0,100%_0,100%_100%)]"
      >
        <span className="sr-only">STAGING</span>
      </div>
    );
  }
  return (
    <div className="pointer-events-none fixed top-0 right-0 z-[1000] size-32 overflow-hidden">
      {/* Centered on the corner's diagonal (top + right offsets equal), so the band is cut
          symmetrically. The left padding matches the tracking after the last letter. */}
      <div className="absolute top-12 right-12 w-56 translate-x-1/2 -translate-y-1/2 rotate-45 bg-purple-700 py-1.5 pl-[0.1em] text-center text-sm font-bold tracking-widest text-white shadow-[0_3px_6px_rgb(0_0_0/0.4)]">
        STAGING
      </div>
    </div>
  );
}
