import { SAFETY_TEST } from "@padvinder/contracts";
import { useEffect, useRef, type ReactNode } from "react";

export type SafetyTestFrameProps = {
  title: string;
  onClose(): void;
  /** The screen's button, anchored at the bottom. */
  footer?: ReactNode;
  children: ReactNode;
};

/**
 * Every screen of the safety test: full screen, over the tab bar, with Sluit at the top left. A
 * modal dialog that takes the focus when it appears, as `BottomSheet` does, so no button shows a
 * focus ring; the app behind it is made `inert` by whoever opens it.
 */
export function SafetyTestFrame({ title, onClose, footer, children }: SafetyTestFrameProps) {
  const dialog = useRef<HTMLDivElement>(null);
  useEffect(() => dialog.current?.focus(), []);
  return (
    <div
      ref={dialog}
      role="dialog"
      aria-modal="true"
      aria-label={title}
      tabIndex={-1}
      className="fixed inset-0 z-40 flex flex-col bg-background text-foreground outline-none"
    >
      <div className="shrink-0 px-2 pt-[env(safe-area-inset-top)]">
        <button
          type="button"
          onClick={onClose}
          className="inline-flex h-11 min-w-11 cursor-pointer items-center rounded-md px-3 text-lg font-medium text-primary outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
        >
          Sluit
        </button>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-4">
        <h1 className="text-2xl leading-snug font-semibold">{title}</h1>
        {SAFETY_TEST.provisional && (
          <p className="mt-1 text-base text-muted-foreground">Voorlopige tekst</p>
        )}
        <div className="mt-4">{children}</div>
      </div>
      {footer && (
        // The shadow falls on the text above, so it shows there is more to scroll to (the
        // maintainer, 4 December 2026).
        <div className="relative shrink-0 bg-background px-4 pt-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] shadow-[0_-12px_16px_-8px_rgb(0_0_0/0.18)]">
          {footer}
        </div>
      )}
    </div>
  );
}
