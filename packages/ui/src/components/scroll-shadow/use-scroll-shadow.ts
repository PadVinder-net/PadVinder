import { useLayoutEffect, useRef } from "react";

/** The height of a scroll shadow in CSS pixels, and the last stretch of scrolling it retracts over. */
export const SCROLL_SHADOW_PX = 24;

/** The eased gradients `scroll-shadow-down` and `scroll-shadow-up` are in `styles.css`. */
const look = "pointer-events-none absolute inset-x-0 z-10 h-6";

/** Where a shadow sits: inside a `relative` wrapper of the scrolling area at its top or bottom,
 *  or on a footer panel under the area, cast upwards. */
export const scrollShadowClass = {
  top: `${look} top-0 origin-top scroll-shadow-down`,
  bottom: `${look} bottom-0 origin-bottom scroll-shadow-up`,
  aboveFooter: `${look} bottom-full origin-bottom scroll-shadow-up`,
} as const;

/**
 * The edges of a scrolling area cast a shadow on it while there is more to scroll to towards that
 * edge; the shadow retracts with the last `SCROLL_SHADOW_PX` of scrolling and is gone at the end,
 * and there is none when everything fits (the maintainer, 4 December 2026). Written to the
 * elements' style on each scroll, not through state, so scrolling does not re-render the screen.
 * `content` is observed too, as content that grows changes what is left. Leave a shadow's ref
 * unattached for an edge without one.
 */
export function useScrollShadow(active = true) {
  const scroller = useRef<HTMLDivElement>(null);
  const content = useRef<HTMLDivElement>(null);
  const top = useRef<HTMLDivElement>(null);
  const bottom = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const element = scroller.current;
    if (!active || element === null) return;
    const scale = (left: number) =>
      `scaleY(${Math.min(Math.max(left, 0), SCROLL_SHADOW_PX) / SCROLL_SHADOW_PX})`;
    const update = () => {
      if (top.current) top.current.style.transform = scale(element.scrollTop);
      if (bottom.current) {
        bottom.current.style.transform = scale(
          element.scrollHeight - element.clientHeight - element.scrollTop,
        );
      }
    };
    update();
    element.addEventListener("scroll", update, { passive: true });
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(update);
    observer?.observe(element);
    if (content.current) observer?.observe(content.current);
    return () => {
      element.removeEventListener("scroll", update);
      observer?.disconnect();
    };
  }, [active]);
  return { scroller, content, top, bottom };
}
