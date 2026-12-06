import { fireEvent, render, screen } from "@testing-library/react";
import { expect, test } from "vitest";
import { SCROLL_SHADOW_PX, useScrollShadow } from "./use-scroll-shadow";

function Area({ active = true }: { active?: boolean }) {
  const { scroller, content, top, bottom } = useScrollShadow(active);
  return (
    <>
      <div ref={top} data-testid="top" />
      <div ref={scroller} data-testid="scroller">
        <div ref={content} />
      </div>
      <div ref={bottom} data-testid="bottom" />
    </>
  );
}

/** jsdom has no layout: give the area its sizes and scroll position by hand. */
function layout(element: HTMLElement, sizes: { scrollHeight: number; clientHeight: number }) {
  Object.defineProperty(element, "scrollHeight", { value: sizes.scrollHeight, configurable: true });
  Object.defineProperty(element, "clientHeight", { value: sizes.clientHeight, configurable: true });
}
function scrollTo(element: HTMLElement, top: number) {
  element.scrollTop = top;
  fireEvent.scroll(element);
}

test("each edge's shadow grows with what is left to scroll towards it, up to its height", () => {
  render(<Area />);
  const scroller = screen.getByTestId("scroller");
  layout(scroller, { scrollHeight: 1000, clientHeight: 400 });

  scrollTo(scroller, 0);
  expect(screen.getByTestId("top").style.transform).toBe("scaleY(0)");
  expect(screen.getByTestId("bottom").style.transform).toBe("scaleY(1)");

  scrollTo(scroller, SCROLL_SHADOW_PX / 2);
  expect(screen.getByTestId("top").style.transform).toBe("scaleY(0.5)");

  // The last 12 px before the end: the bottom shadow is half retracted.
  scrollTo(scroller, 600 - SCROLL_SHADOW_PX / 2);
  expect(screen.getByTestId("top").style.transform).toBe("scaleY(1)");
  expect(screen.getByTestId("bottom").style.transform).toBe("scaleY(0.5)");

  scrollTo(scroller, 600);
  expect(screen.getByTestId("bottom").style.transform).toBe("scaleY(0)");
});

test("an inactive area leaves its shadows alone", () => {
  render(<Area active={false} />);
  const scroller = screen.getByTestId("scroller");
  layout(scroller, { scrollHeight: 1000, clientHeight: 400 });
  scrollTo(scroller, 100);
  expect(screen.getByTestId("top").style.transform).toBe("");
});
