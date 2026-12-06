/** jsdom has no `visualViewport`: a stand-in whose box a test sets and announces. */
export class FakeVisualViewport extends EventTarget {
  offsetTop = 0;
  height = 844;
  move(box: { offsetTop?: number; height?: number }, event: "resize" | "scroll" = "resize") {
    Object.assign(this, box);
    this.dispatchEvent(new Event(event));
  }
}

export function installFakeVisualViewport(): { viewport: FakeVisualViewport; restore(): void } {
  const viewport = new FakeVisualViewport();
  Object.defineProperty(window, "visualViewport", { value: viewport, configurable: true });
  return {
    viewport,
    restore: () => {
      Reflect.deleteProperty(window, "visualViewport");
    },
  };
}
