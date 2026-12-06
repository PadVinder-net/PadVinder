import { useEffect, useState } from "react";

/** The part of the page the person sees, in CSS pixels from the top of the layout viewport. */
export type VisualViewportBox = { offsetTop: number; height: number };

function read(viewport: VisualViewport): VisualViewportBox {
  return { offsetTop: viewport.offsetTop, height: viewport.height };
}

/**
 * The visible part of the page, kept up to date. On an iPhone the on-screen keyboard does not
 * shrink the page: it only shrinks this box, so an element fixed to the bottom ends up behind the
 * keyboard. `null` while `active` is false and where the browser has no `visualViewport`.
 */
export function useVisualViewport(active = true): VisualViewportBox | null {
  const [box, setBox] = useState<VisualViewportBox | null>(() =>
    active && typeof window !== "undefined" && window.visualViewport
      ? read(window.visualViewport)
      : null,
  );
  useEffect(() => {
    const viewport = window.visualViewport;
    if (!active || !viewport) {
      setBox(null);
      return;
    }
    const update = () =>
      setBox((previous) => {
        const next = read(viewport);
        return previous?.offsetTop === next.offsetTop && previous.height === next.height
          ? previous
          : next;
      });
    update();
    viewport.addEventListener("resize", update);
    viewport.addEventListener("scroll", update);
    return () => {
      viewport.removeEventListener("resize", update);
      viewport.removeEventListener("scroll", update);
    };
  }, [active]);
  return box;
}
