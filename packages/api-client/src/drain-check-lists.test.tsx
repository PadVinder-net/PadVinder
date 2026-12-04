import { QueryClientProvider, type QueryClient } from "@tanstack/react-query";
import { renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { client } from "./generated/client.gen";
import { getDrainQueryKey, listDrainChecksQueryKey } from "./generated/@tanstack/react-query.gen";
import { refetchDrainChecks, useDrainChecks } from "./index";
import { createTestQueryClient } from "./testing";

const drainId = "0192f3c0-0000-7000-8000-000000000001";
const otherDrainId = "0192f3c0-0000-7000-8000-000000000002";
const answer = { season: 2027, checks: [] };

beforeEach(() => client.setConfig({ baseUrl: "http://localhost" }));
afterEach(() => {
  client.setConfig({ baseUrl: "", fetch: globalThis.fetch });
  vi.restoreAllMocks();
});

/** Answers by "METHOD /path"; records every request. */
function mockApi(answers: Record<string, () => Response>) {
  const calls: string[] = [];
  client.setConfig({
    fetch: async (input: Request | string | URL, init?: RequestInit) => {
      const request = new Request(input, init);
      const call = `${request.method} ${new URL(request.url).pathname}`;
      calls.push(call);
      const respond = answers[call];
      if (!respond) throw new TypeError(`No mock for ${call}`);
      return respond();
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

test("useDrainChecks loads the drain's checks", async () => {
  mockApi({ [`GET /api/drains/${drainId}/checks`]: () => Response.json(answer) });
  const { result } = setup(() => useDrainChecks(drainId));
  await waitFor(() => expect(result.current.data).toEqual(answer));
});

test("useDrainChecks without an ID asks nothing", () => {
  const calls = mockApi({});
  const { result } = setup(() => useDrainChecks(undefined));
  expect(result.current.fetchStatus).toBe("idle");
  expect(calls).toEqual([]);
});

test.each([
  [404, "not_found"],
  [403, "not_allowed"],
])("a %i on a drain's checks is final", async (status, code) => {
  const calls = mockApi({ [`GET /api/drains/${drainId}/checks`]: refusal(status, code) });
  const queryClient = createTestQueryClient();
  queryClient.setDefaultOptions({ queries: { retry: 3, retryDelay: 0 } });
  const { result } = setup(() => useDrainChecks(drainId), queryClient);
  await waitFor(() => expect(result.current.isError).toBe(true));
  expect(calls).toHaveLength(1);
});

test("refetchDrainChecks refetches one drain's checks, or every drain's without an ID", () => {
  const queryClient = createTestQueryClient();
  const mine = listDrainChecksQueryKey({ path: { drainId } });
  const other = listDrainChecksQueryKey({ path: { drainId: otherDrainId } });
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
  const { result, queryClient } = setup(() => useDrainChecks(drainId));
  await waitFor(() => expect(result.current.isError).toBe(true));
  expect(calls).toHaveLength(1);
  await refetchDrainChecks(queryClient, drainId);
  expect(calls).toHaveLength(1);
});
