import "@testing-library/jest-dom/vitest";
import { cleanup } from "@testing-library/react";
import { afterEach } from "vitest";

afterEach(cleanup);
// The login form keeps its address in the hash (`useHashParam`), which jsdom keeps between tests.
afterEach(() => {
  if (typeof window !== "undefined") window.history.replaceState(null, "", "/");
});

// jsdom has no ResizeObserver; Radix's checkbox needs one.
globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
};

// jsdom has no layout: the round's list scrolls a row into view and makes it pulse. Tests in
// the node environment have no `Element` at all.
if (typeof Element !== "undefined") {
  Element.prototype.scrollIntoView ??= () => {};
  Element.prototype.animate ??= () => ({}) as Animation;
}
