import { fireEvent, render } from "@testing-library/react";
import { expect, test } from "vitest";
import { SafetyTestFrame } from "./safety-test-frame";

function renderFrame() {
  const { container } = render(
    <SafetyTestFrame
      title="Zo controleer je een put"
      onClose={() => {}}
      footer={<button>Verder</button>}
    >
      <p>Tekst</p>
    </SafetyTestFrame>,
  );
  const scroller = container.querySelector<HTMLElement>('[data-slot="safety-test-scroller"]')!;
  const shadow = container.querySelector<HTMLElement>('[data-slot="safety-test-shadow"]')!;
  Object.defineProperty(scroller, "scrollHeight", { value: 1000 });
  Object.defineProperty(scroller, "clientHeight", { value: 500 });
  return { scroller, shadow };
}

function scrollTo(scroller: HTMLElement, top: number) {
  scroller.scrollTop = top;
  fireEvent.scroll(scroller);
}

test("the footer's shadow shows while there is more to scroll to, and retracts over the last 24 px", () => {
  const { scroller, shadow } = renderFrame();
  scrollTo(scroller, 0);
  expect(shadow.style.transform).toBe("scaleY(1)");
  scrollTo(scroller, 488);
  expect(shadow.style.transform).toBe("scaleY(0.5)");
  scrollTo(scroller, 500);
  expect(shadow.style.transform).toBe("scaleY(0)");
});
