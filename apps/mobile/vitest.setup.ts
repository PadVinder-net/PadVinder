import "fake-indexeddb/auto";
import "@testing-library/jest-dom/vitest";
import { cleanup } from "@testing-library/react";
import { afterEach } from "vitest";
import { installFetchProxy } from "@padvinder/api-client/testing";

installFetchProxy();
afterEach(cleanup);

// jsdom has no EventSource; the gate opens the live stream, which these tests do not use.
if (typeof globalThis.EventSource === "undefined") {
  globalThis.EventSource = class {
    static CLOSED = 2;
    readyState = 0;
    onopen: (() => void) | null = null;
    onerror: (() => void) | null = null;
    addEventListener() {}
    close() {}
  } as unknown as typeof EventSource;
}

// jsdom has no ResizeObserver; Radix's checkbox (in Werkt de app niet goed?) needs one.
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
