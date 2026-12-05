import { QueryClientProvider, type QueryClient } from "@tanstack/react-query";
import { renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { client } from "./generated/client.gen";
import {
  getDrainQueryKey,
  listDrainChecksInfiniteQueryKey,
} from "./generated/@tanstack/react-query.gen";
import { refetchDrainChecks, useDrainChecks } from "./index";
import { createTestQueryClient } from "./testing";

const drainId = "0192f3c0-0000-7000-8000-000000000001";
const otherDrainId = "0192f3c0-0000-7000-8000-000000000002";
const check = (id: string) => ({
  id,
  observedAt: "2027-03-01T19:00:00.000Z",
  person: { kind: "named", name: "Lies" },
  outcome: "empty",
  failureReason: null,
  failureText: null,
  note: null,
  changed: false,
  inRound: false,
  animals: [],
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

test("useDrainChecks loads the season's first page, then the next by its cursor", async () => {
  const calls = mockApi({
    [`GET /api/drains/${drainId}/checks`]: (url) =>
      Response.json(
        url.searchParams.get("cursor") === cursor
          ? { season: 2026, checks: [check(secondId)], nextCursor: null }
          : { season: 2026, checks: [check(firstId)], nextCursor: cursor },
      ),
  });
  const { result } = setup(() => useDrainChecks(drainId, 2026));
  await waitFor(() => expect(result.current.checks.map((c) => c.id)).toEqual([firstId]));
  expect(result.current.hasMore).toBe(true);
  result.current.loadMore();
  await waitFor(() => expect(result.current.checks.map((c) => c.id)).toEqual([firstId, secondId]));
  expect(result.current.hasMore).toBe(false);
  expect(calls).toEqual([
    `GET /api/drains/${drainId}/checks?season=2026`,
    `GET /api/drains/${drainId}/checks?season=2026&cursor=${encodeURIComponent(cursor)}`,
  ]);
});

test("a failed next page keeps the first and sets loadMoreFailed", async () => {
  mockApi({
    [`GET /api/drains/${drainId}/checks`]: (url) =>
      url.searchParams.has("cursor")
        ? refusal(500, "internal_error")()
        : Response.json({ season: 2027, checks: [check(firstId)], nextCursor: cursor }),
  });
  const queryClient = createTestQueryClient();
  queryClient.setDefaultOptions({ queries: { retryDelay: 0 } });
  const { result } = setup(() => useDrainChecks(drainId, 2027), queryClient);
  await waitFor(() => expect(result.current.hasMore).toBe(true));
  result.current.loadMore();
  await waitFor(() => expect(result.current.loadMoreFailed).toBe(true));
  expect(result.current.checks.map((c) => c.id)).toEqual([firstId]);
  expect(result.current.error).toBeNull();
});

test.each([
  [404, "not_found"],
  [403, "not_allowed"],
])("a %i on a drain's checks is final", async (status, code) => {
  const calls = mockApi({ [`GET /api/drains/${drainId}/checks`]: refusal(status, code) });
  const queryClient = createTestQueryClient();
  queryClient.setDefaultOptions({ queries: { retry: 3, retryDelay: 0 } });
  const { result } = setup(() => useDrainChecks(drainId, 2027), queryClient);
  await waitFor(() => expect(result.current.error).not.toBeNull());
  expect(calls).toHaveLength(1);
});

test("refetchDrainChecks refetches one drain's checks, or every drain's without an ID", () => {
  const queryClient = createTestQueryClient();
  const mine = listDrainChecksInfiniteQueryKey({ path: { drainId }, query: { season: 2027 } });
  const other = listDrainChecksInfiniteQueryKey({
    path: { drainId: otherDrainId },
    query: { season: 2026 },
  });
  const drain = getDrainQueryKey({ path: { drainId } });
  for (const key of [mine, other, drain]) queryClient.setQueryData(key, {});
  const invalidated = (key: readonly unknown[]) => queryClient.getQueryState(key)?.isInvalidated;
  void refetchDrainChecks(queryClient, drainId);
  expect(invalidated(mine)).toBe(true);
  expect(invalidated(other)).toBe(false);
  expect(invalidated(drain)).toBe(false);
  void refetchDrainChecks(queryClient);
  expect(invalidated(other)).toBe(true);
});

test("refetchDrainChecks leaves a query that waits for a passkey alone", async () => {
  const calls = mockApi({
    [`GET /api/drains/${drainId}/checks`]: refusal(403, "passkey_required"),
  });
  const { result, queryClient } = setup(() => useDrainChecks(drainId, 2027));
  await waitFor(() => expect(result.current.error).not.toBeNull());
  expect(calls).toHaveLength(1);
  await refetchDrainChecks(queryClient, drainId);
  expect(calls).toHaveLength(1);
});
