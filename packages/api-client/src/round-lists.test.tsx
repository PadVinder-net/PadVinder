import { QueryClientProvider, type QueryClient } from "@tanstack/react-query";
import { renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { client } from "./generated/client.gen";
import { useTransectRounds } from "./index";
import { createTestQueryClient } from "./testing";

const transectId = "0192f3c0-0000-7000-8000-000000000001";
const round = (id: string) => ({
  id,
  startedAt: "2027-03-01T19:00:00.000Z",
  endedAt: null,
  endedBy: null,
  person: { kind: "named", name: "Lies" },
  drainCount: 0,
  failedCount: 0,
});
const firstId = "0192f3c0-0000-7000-8000-0000000000a1";
const secondId = "0192f3c0-0000-7000-8000-0000000000a2";
const cursor = `2027-03-01T19:00:00.000000Z_${firstId}`;

beforeEach(() => client.setConfig({ baseUrl: "http://localhost" }));
afterEach(() => {
  client.setConfig({ baseUrl: "", fetch: globalThis.fetch });
  vi.restoreAllMocks();
});

/** Answers by "METHOD /path"; records every request with its query. */
function mockApi(answers: Record<string, (url: URL) => Response>) {
  const calls: string[] = [];
  client.setConfig({
    fetch: async (input: Request | string | URL, init?: RequestInit) => {
      const request = new Request(input, init);
      const url = new URL(request.url);
      const call = `${request.method} ${url.pathname}`;
      calls.push(`${call}${url.search}`);
      const respond = answers[call];
      if (!respond) throw new TypeError(`No mock for ${call}`);
      return respond(url);
    },
  });
  return calls;
}

function setup<T>(hook: () => T, queryClient: QueryClient = createTestQueryClient()) {
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  );
  return { queryClient, ...renderHook(hook, { wrapper }) };
}

const refusal = (status: number, code: string) => () =>
  Response.json({ statusCode: status, error: "x", message: "x", code }, { status });

test("useTransectRounds loads the first page, then the next by its cursor", async () => {
  const calls = mockApi({
    [`GET /api/transects/${transectId}/rounds`]: (url) =>
      Response.json(
        url.searchParams.get("cursor") === cursor
          ? { rounds: [round(secondId)], nextCursor: null }
          : { rounds: [round(firstId)], nextCursor: cursor },
      ),
  });
  const { result } = setup(() => useTransectRounds(transectId));
  await waitFor(() => expect(result.current.rounds.map((r) => r.id)).toEqual([firstId]));
  expect(result.current.hasMore).toBe(true);
  result.current.loadMore();
  await waitFor(() => expect(result.current.rounds.map((r) => r.id)).toEqual([firstId, secondId]));
  expect(result.current.hasMore).toBe(false);
  expect(calls).toEqual([
    `GET /api/transects/${transectId}/rounds`,
    `GET /api/transects/${transectId}/rounds?cursor=${encodeURIComponent(cursor)}`,
  ]);
});

test("a failed next page keeps the first and sets loadMoreFailed", async () => {
  mockApi({
    [`GET /api/transects/${transectId}/rounds`]: (url) =>
      url.searchParams.has("cursor")
        ? refusal(500, "internal_error")()
        : Response.json({ rounds: [round(firstId)], nextCursor: cursor }),
  });
  const queryClient = createTestQueryClient();
  queryClient.setDefaultOptions({ queries: { retryDelay: 0 } });
  const { result } = setup(() => useTransectRounds(transectId), queryClient);
  await waitFor(() => expect(result.current.hasMore).toBe(true));
  result.current.loadMore();
  await waitFor(() => expect(result.current.loadMoreFailed).toBe(true));
  expect(result.current.rounds.map((r) => r.id)).toEqual([firstId]);
  expect(result.current.error).toBeNull();
});

test.each([
  [404, "not_found"],
  [403, "not_allowed"],
])("a %i on a route's rounds is final", async (status, code) => {
  const calls = mockApi({ [`GET /api/transects/${transectId}/rounds`]: refusal(status, code) });
  const queryClient = createTestQueryClient();
  queryClient.setDefaultOptions({ queries: { retry: 3, retryDelay: 0 } });
  const { result } = setup(() => useTransectRounds(transectId), queryClient);
  await waitFor(() => expect(result.current.error).not.toBeNull());
  expect(calls).toHaveLength(1);
});
