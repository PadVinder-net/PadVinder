import { QueryClient } from "@tanstack/react-query";
import { afterEach } from "vitest";

type FetchHandler = (request: Request) => Promise<Response>;

const noHandler: FetchHandler = async (request) => {
  throw new TypeError(`No mock for ${request.url}`);
};
let handler = noHandler;

/**
 * The generated API client keeps the `fetch` it finds when its module loads, so stubbing the global
 * later is too late. This installs one stable `fetch` up front (called from `vitest.setup.ts`)
 * that forwards to whatever `mockFetch` set.
 */
export function installFetchProxy() {
  // The generated client builds `new Request("/api/...")`, which Node rejects without a base URL.
  const NativeRequest = globalThis.Request;
  globalThis.Request = class extends NativeRequest {
    constructor(input: RequestInfo | URL, init?: RequestInit) {
      super(typeof input === "string" ? new URL(input, "http://localhost") : input, init);
    }
  };
  globalThis.fetch = (input, init) => handler(new Request(input, init));
  afterEach(() => {
    handler = noHandler;
  });
}

/**
 * Answers `fetch` by URL path, or by "METHOD /path". A `Response` is returned as is; a function is
 * called with the request and its result used in the same way (throwing a `TypeError` is a network
 * failure); anything else becomes a 200 JSON body.
 */
export function mockFetch(routes: Record<string, unknown>) {
  const calls: string[] = [];
  handler = async (request) => {
    const path = new URL(request.url).pathname;
    calls.push(path);
    // A key like "PATCH /api/me" answers only that method and wins over the plain path.
    const route = routes[`${request.method} ${path}`] ?? routes[path];
    if (route === undefined) throw new TypeError(`No mock for ${request.url}`);
    const answer: unknown =
      typeof route === "function" ? await (route as (request: Request) => unknown)(request) : route;
    return answer instanceof Response ? answer.clone() : Response.json(answer);
  };
  return { calls };
}

/** Never answers: the request stays pending. */
export function mockPendingFetch() {
  handler = () => new Promise(() => {});
}

/** A client that does not retry, so failures show up at once. */
export function createTestQueryClient() {
  return new QueryClient({ defaultOptions: { queries: { retry: false } } });
}

/**
 * A stand-in for the browser's `EventSource`. Every instance is kept in `instances`; `emit` sends
 * an event, `fail` an error.
 */
export class FakeEventSource {
  static readonly CONNECTING = 0;
  static readonly OPEN = 1;
  static readonly CLOSED = 2;
  static instances: FakeEventSource[] = [];
  listeners = new Map<string, Array<(event: MessageEvent) => void>>();
  onopen: (() => void) | null = null;
  onerror: (() => void) | null = null;
  readyState = FakeEventSource.CONNECTING;
  closed = false;
  constructor(readonly url: string) {
    FakeEventSource.instances.push(this);
  }
  addEventListener(type: string, listener: (event: MessageEvent) => void) {
    this.listeners.set(type, [...(this.listeners.get(type) ?? []), listener]);
  }
  close() {
    this.closed = true;
    this.readyState = FakeEventSource.CLOSED;
  }
  emit(type: string, data: string) {
    for (const listener of this.listeners.get(type) ?? [])
      listener(new MessageEvent(type, { data }));
  }
  /** A dropped connection the browser retries (CONNECTING), or an error answer it gives up on. */
  fail(givenUp: boolean) {
    this.readyState = givenUp ? FakeEventSource.CLOSED : FakeEventSource.CONNECTING;
    this.onerror?.();
  }
}
