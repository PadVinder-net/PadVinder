import { SAFETY_TEST } from "@padvinder/contracts";
import { useEffect, useLayoutEffect, useRef, type ReactNode } from "react";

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
/** The height of the footer's shadow in CSS pixels, and the last stretch of scrolling it retracts over. */
const SHADOW_PX = 24;

/**
 * The footer casts a shadow on the text while there is more to scroll to, and it retracts with the
 * last `SHADOW_PX` of scrolling (the maintainer, 4 December 2026). Written to the element's style
 * on each scroll, not through state, so scrolling does not re-render the screen.
 */
function useScrollShadow(active: boolean) {
  const scroller = useRef<HTMLDivElement>(null);
  const content = useRef<HTMLDivElement>(null);
  const shadow = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const element = scroller.current;
    const cast = shadow.current;
    if (!active || element === null || cast === null) return;
    const update = () => {
      const left = element.scrollHeight - element.clientHeight - element.scrollTop;
      cast.style.transform = `scaleY(${Math.min(Math.max(left, 0), SHADOW_PX) / SHADOW_PX})`;
    };
    update();
    element.addEventListener("scroll", update, { passive: true });
    // A wrong answer or a resized screen changes how far there is left to scroll.
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(update);
    observer?.observe(element);
    if (content.current) observer?.observe(content.current);
    return () => {
      element.removeEventListener("scroll", update);
      observer?.disconnect();
    };
  }, [active]);
  return { scroller, content, shadow };
}

export function SafetyTestFrame({ title, onClose, footer, children }: SafetyTestFrameProps) {
  const dialog = useRef<HTMLDivElement>(null);
  useEffect(() => dialog.current?.focus(), []);
  const { scroller, content, shadow } = useScrollShadow(Boolean(footer));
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
      <div
        ref={scroller}
        data-slot="safety-test-scroller"
        className="min-h-0 flex-1 overflow-y-auto px-4 pb-4"
      >
        <div ref={content}>
          <h1 className="text-2xl leading-snug font-semibold">{title}</h1>
          {SAFETY_TEST.provisional && (
            <p className="mt-1 text-base text-muted-foreground">Voorlopige tekst</p>
          )}
          <div className="mt-4">{children}</div>
        </div>
      </div>
      {footer && (
        <div className="relative shrink-0 bg-background px-4 pt-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))]">
          <div
            ref={shadow}
            aria-hidden="true"
            data-slot="safety-test-shadow"
            className="pointer-events-none absolute inset-x-0 bottom-full h-6 origin-bottom bg-linear-to-t from-black/15 to-transparent"
          />
          {footer}
        </div>
      )}
    </div>
  );
}
