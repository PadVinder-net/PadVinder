import { useEffect, useRef, type ReactNode } from "react";

export type MapSheetProps = {
  title: ReactNode;
  /** The region's accessible name; defaults to the title when that is text. */
  label?: string;
  onClose(): void;
  children: ReactNode;
  /** Room for the buttons of later slices. */
  footer?: ReactNode;
  /** The sheet's height in pixels, so the map can keep its controls above it. */
  onHeight?(px: number): void;
};

/**
 * A sheet over the lower part of the map, above the tab bar (3.5rem plus the safe area). As high as
 * its content, at most half the screen, scrolling inside.
 */
export function MapSheet({ title, label, onClose, children, footer, onHeight }: MapSheetProps) {
  const root = useRef<HTMLElement>(null);
  const report = useRef(onHeight);
  report.current = onHeight;
  useEffect(() => {
    const element = root.current;
    if (element === null || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => report.current?.(element.offsetHeight));
    observer.observe(element);
    report.current?.(element.offsetHeight);
    return () => observer.disconnect();
  }, []);
  const name = label ?? (typeof title === "string" ? title : undefined);
  return (
    <section
      ref={root}
      role="region"
      aria-label={name}
      className="fixed inset-x-0 bottom-[calc(3.5rem+env(safe-area-inset-bottom))] z-10 flex max-h-[50dvh] flex-col rounded-t-2xl bg-white px-3 pb-4 text-foreground shadow-[0_-2px_12px_rgba(0,0,0,0.2)]"
    >
      <div aria-hidden="true" className="mx-auto mt-2 h-1 w-10 shrink-0 rounded-full bg-gray-300" />
      <div className="flex shrink-0 items-start justify-between gap-2">
        <h2 className="flex min-w-0 items-center gap-2 pt-2.5 pl-2.5 text-xl leading-snug font-semibold">
          {title}
        </h2>
        <button
          type="button"
          aria-label="Sluit"
          onClick={onClose}
          className="inline-flex size-11 shrink-0 cursor-pointer items-center justify-center rounded-md focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none"
        >
          <svg
            aria-hidden="true"
            viewBox="0 0 24 24"
            className="size-6"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="M18 6 6 18M6 6l12 12" />
          </svg>
        </button>
      </div>
      <div className="min-h-0 overflow-y-auto px-2.5">{children}</div>
      <div data-slot="sheet-footer" className="px-2.5 empty:hidden">
        {footer}
      </div>
    </section>
  );
}

/** A route's color as a dot; a ring in grey for a route that is not the person's. */
export function ColorDot({ color }: { color: string | null }) {
  return (
    <span
      aria-hidden="true"
      className="inline-block size-3.5 shrink-0 rounded-full border-2"
      style={
        color === null ? { borderColor: "#9ca3af" } : { backgroundColor: color, borderColor: color }
      }
    />
  );
}
