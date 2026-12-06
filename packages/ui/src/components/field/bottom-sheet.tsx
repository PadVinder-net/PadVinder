import { Dialog as DialogPrimitive } from "radix-ui";
import { useRef, type ReactNode } from "react";
import { cn } from "../../lib/utils";
import { scrollShadowClass, useScrollShadow } from "../scroll-shadow/use-scroll-shadow";
import { useVisualViewport } from "./use-visual-viewport";

/** The space a filling sheet leaves above itself, so the page behind stays in view. */
export const SHEET_TOP_GAP_PX = 16;

export type BottomSheetProps = {
  title: string;
  onClose(): void;
  /** Shown under the title and never scrolled away, such as a search field. */
  header?: ReactNode;
  /**
   * Always as high as allowed, whatever the content, and above the on-screen keyboard: for a
   * sheet whose content changes while the person types, so it does not move under their finger.
   */
  fill?: boolean;
  children: ReactNode;
};

/**
 * A sheet over the lower part of the screen, tab bar included, with a darkened backdrop. As high
 * as its content, at most 85% of the screen, scrolling inside. It closes through Sluit, the
 * Escape key and a tap on the backdrop. Mount it to open it. With `fill` it is always 85% of the
 * screen high, and shrinks to the part above the on-screen keyboard while that shows.
 *
 * On opening, focus goes to the sheet itself, as in Modal, so no button shows a focus ring.
 */
export function BottomSheet({ title, onClose, header, fill = false, children }: BottomSheetProps) {
  const content = useRef<HTMLDivElement>(null);
  const visible = useVisualViewport(fill);
  return (
    <DialogPrimitive.Root open onOpenChange={(next) => (next ? undefined : onClose())}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-black/50" />
        <DialogPrimitive.Content
          ref={content}
          onOpenAutoFocus={(event) => {
            event.preventDefault();
            content.current?.focus();
          }}
          aria-describedby={undefined}
          // The visible box's bottom edge is the keyboard's top edge; the sheet hangs above it.
          style={
            visible
              ? {
                  top: visible.offsetTop + visible.height,
                  height: `min(85dvh, ${visible.height - SHEET_TOP_GAP_PX}px)`,
                  transform: "translateY(-100%)",
                }
              : undefined
          }
          className={cn(
            "fixed inset-x-0 z-50 flex max-h-[85dvh] flex-col rounded-t-2xl bg-background px-3 pb-[calc(1rem+env(safe-area-inset-bottom))] text-foreground shadow-[0_-2px_12px_rgba(0,0,0,0.2)] outline-none",
            visible ? null : "bottom-0",
            fill && !visible ? "h-[85dvh]" : null,
            // White below the sheet too: Safari's toolbar and the bar above the keyboard are
            // see-through, and would show the page under the sheet (the maintainer, 6 December 2026).
            "after:absolute after:inset-x-0 after:top-full after:h-[100lvh] after:bg-background",
          )}
        >
          <div
            aria-hidden="true"
            className="mx-auto mt-2 h-1 w-10 shrink-0 rounded-full bg-gray-300"
          />
          <div className="flex shrink-0 items-start justify-between gap-2">
            <DialogPrimitive.Title className="pt-2.5 pl-2.5 text-xl leading-snug font-semibold">
              {title}
            </DialogPrimitive.Title>
            <DialogPrimitive.Close
              aria-label="Sluit"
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
            </DialogPrimitive.Close>
          </div>
          {header === undefined ? null : <div className="shrink-0 px-2.5">{header}</div>}
          <SheetScroller fill={fill}>{children}</SheetScroller>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}

/**
 * The sheet's scrolling part, edge to edge so its scroll shadows span the sheet. A component of
 * its own: Radix mounts the portal's content a render later, and the shadows need its elements.
 */
function SheetScroller({ fill, children }: { fill: boolean; children: ReactNode }) {
  const shadows = useScrollShadow();
  return (
    <div className={cn("relative -mx-3 flex min-h-0 flex-col", fill ? "flex-1" : null)}>
      <div ref={shadows.top} aria-hidden="true" className={scrollShadowClass.top} />
      <div ref={shadows.bottom} aria-hidden="true" className={scrollShadowClass.bottom} />
      <div
        ref={shadows.scroller}
        className={cn("min-h-0 overflow-y-auto px-5.5", fill ? "flex-1" : null)}
      >
        <div ref={shadows.content}>{children}</div>
      </div>
    </div>
  );
}
