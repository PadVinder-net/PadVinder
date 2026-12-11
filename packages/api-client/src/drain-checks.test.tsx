import { QueryClientProvider, type QueryClient } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { client } from "./generated/client.gen";
import {
  getDrainCheckQueryKey,
  getMeQueryKey,
  getRoundQueryKey,
  getRunningRoundQueryKey,
  listDrainsQueryKey,
  listTransectRoundsInfiniteQueryKey,
} from "./generated/@tanstack/react-query.gen";
import {
  forgetRunningRound,
  refetchDrainCheck,
  refetchRounds,
  useAnimalSuggestions,
  useDrainCheck,
  PASS_SAFETY_TEST_TIMEOUT_MS,
  usePassSafetyTest,
  useRound,
  useRunningRound,
} from "./index";
import { createTestQueryClient } from "./testing";

const organizationId = "0192f3c0-0000-7000-8000-000000000001";
const roundId = "0192f3c0-0000-7000-8000-000000000002";
const checkId = "0192f3c0-0000-7000-8000-000000000003";
const otherCheckId = "0192f3c0-0000-7000-8000-000000000004";

const round = {
  id: roundId,
  organizationId,
  transectId: "0192f3c0-0000-7000-8000-000000000005",
  startedAt: "2027-03-01T20:00:00.000Z",
  endedAt: null,
  endedBy: null,
  lastActivityAt: "2027-03-01T20:00:00.000Z",
  transectName: "Rondje Noord",
};
const clearance = {
  id: "0192f3c0-0000-7000-8000-000000000006",
  season: 2027,
  testVersion: 1,
  passedAt: "2027-03-01T19:00:00.000Z",
};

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
      const answer = answers[call];
      if (!answer) throw new TypeError(`No mock for ${call}`);
      return answer();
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

test("useRunningRound loads the person's running round", async () => {
  mockApi({ "GET /api/me/running-round": () => Response.json({ round }) });
  const { result } = setup(() => useRunningRound());
  await waitFor(() => expect(result.current.data).toEqual({ round }));
});

test("useRound, useDrainCheck and useAnimalSuggestions load from their paths", async () => {
  const calls = mockApi({
    [`GET /api/rounds/${roundId}`]: () => Response.json({ round }),
    [`GET /api/drain-checks/${checkId}`]: () => Response.json({ id: checkId }),
    [`GET /api/organizations/${organizationId}/animal-suggestions`]: () =>
      Response.json({ suggestions: [] }),
  });
  const { result } = setup(() => ({
    round: useRound(roundId),
    check: useDrainCheck(checkId),
    suggestions: useAnimalSuggestions(organizationId),
  }));
  await waitFor(() => expect(result.current.suggestions.data).toEqual({ suggestions: [] }));
  await waitFor(() => expect(result.current.round.data).toEqual({ round }));
  await waitFor(() => expect(result.current.check.data).toEqual({ id: checkId }));
  expect(calls).toHaveLength(3);
});

test("a hook without an ID asks nothing", () => {
  const calls = mockApi({});
  const { result } = setup(() => ({
    round: useRound(undefined),
    check: useDrainCheck(undefined),
    suggestions: useAnimalSuggestions(undefined),
  }));
  expect(result.current.round.fetchStatus).toBe("idle");
  expect(result.current.check.fetchStatus).toBe("idle");
  expect(result.current.suggestions.fetchStatus).toBe("idle");
  expect(calls).toEqual([]);
});

test("a 404 on a round is final", async () => {
  const calls = mockApi({
    [`GET /api/rounds/${roundId}`]: () =>
      Response.json(
        { statusCode: 404, error: "Not Found", message: "x", code: "not_found" },
        { status: 404 },
      ),
  });
  const queryClient = createTestQueryClient();
  queryClient.setDefaultOptions({ queries: { retry: 3, retryDelay: 0 } });
  const { result } = setup(() => useRound(roundId), queryClient);
  await waitFor(() => expect(result.current.isError).toBe(true));
  expect(calls).toHaveLength(1);
});

test("refetchRounds refetches the round detail, the running round and the route's rounds, nothing else", () => {
  const queryClient = createTestQueryClient();
  const roundKey = getRoundQueryKey({ path: { roundId } });
  const runningKey = getRunningRoundQueryKey();
  const listKey = listTransectRoundsInfiniteQueryKey({ path: { transectId: roundId } });
  const drainsKey = listDrainsQueryKey({ path: { organizationId } });
  const checkKey = getDrainCheckQueryKey({ path: { checkId } });
  for (const key of [roundKey, runningKey, listKey, drainsKey, checkKey]) {
    queryClient.setQueryData(key, {});
  }
  void refetchRounds(queryClient);
  const invalidated = (key: readonly unknown[]) => queryClient.getQueryState(key)?.isInvalidated;
  expect(invalidated(roundKey)).toBe(true);
  expect(invalidated(runningKey)).toBe(true);
  expect(invalidated(listKey)).toBe(true);
  expect(invalidated(drainsKey)).toBe(false);
  expect(invalidated(checkKey)).toBe(false);
});

test("refetchRounds leaves a query that waits for a passkey alone", async () => {
  const calls = mockApi({
    "GET /api/me/running-round": () =>
      Response.json(
        { statusCode: 403, error: "Forbidden", message: "x", code: "passkey_required" },
        { status: 403 },
      ),
  });
  const { result, queryClient } = setup(() => useRunningRound());
  await waitFor(() => expect(result.current.isError).toBe(true));
  expect(calls).toHaveLength(1);
  await refetchRounds(queryClient);
  expect(calls).toHaveLength(1);
});

test("refetchDrainCheck refetches one check, or every check without an ID", () => {
  const queryClient = createTestQueryClient();
  const mine = getDrainCheckQueryKey({ path: { checkId } });
  const other = getDrainCheckQueryKey({ path: { checkId: otherCheckId } });
  queryClient.setQueryData(mine, {});
  queryClient.setQueryData(other, {});
  const invalidated = (key: readonly unknown[]) => queryClient.getQueryState(key)?.isInvalidated;
  void refetchDrainCheck(queryClient, checkId);
  expect(invalidated(mine)).toBe(true);
  expect(invalidated(other)).toBe(false);
  void refetchDrainCheck(queryClient);
  expect(invalidated(other)).toBe(true);
});

test("usePassSafetyTest sends the test, refetches me and calls onPassed", async () => {
  const calls = mockApi({
    "POST /api/safety-clearances": () => Response.json(clearance, { status: 201 }),
  });
  const onPassed = vi.fn();
  const queryClient = createTestQueryClient();
  queryClient.setQueryData(getMeQueryKey(), null);
  const { result } = setup(() => usePassSafetyTest({ onPassed }), queryClient);
  await act(() =>
    result.current.mutateAsync({
      id: "0192f3c0-0000-7000-8000-000000000007",
      testVersion: 1,
      passedAt: clearance.passedAt,
      answers: [],
    }),
  );
  expect(calls).toEqual(["POST /api/safety-clearances"]);
  expect(onPassed).toHaveBeenCalledWith(clearance);
  expect(queryClient.getQueryState(getMeQueryKey())?.isInvalidated).toBe(true);
});

test("usePassSafetyTest throws the API's error", async () => {
  mockApi({
    "POST /api/safety-clearances": () =>
      Response.json(
        { statusCode: 400, error: "Bad Request", message: "x", code: "invalid_request" },
        { status: 400 },
      ),
  });
  const onPassed = vi.fn();
  const { result } = setup(() => usePassSafetyTest({ onPassed }));
  await expect(
    act(() =>
      result.current.mutateAsync({
        id: "0192f3c0-0000-7000-8000-000000000007",
        testVersion: 1,
        passedAt: clearance.passedAt,
        answers: [],
      }),
    ),
  ).rejects.toMatchObject({ code: "invalid_request" });
  expect(onPassed).not.toHaveBeenCalled();
});

test("usePassSafetyTest gives up after 20 seconds", async () => {
  const timeout = new AbortController();
  const timeoutSpy = vi.spyOn(AbortSignal, "timeout").mockReturnValue(timeout.signal);
  client.setConfig({
    fetch: (input: Request | string | URL, init?: RequestInit) => {
      const request = new Request(input, init);
      return new Promise<Response>((_, reject) =>
        request.signal.addEventListener("abort", () => reject(request.signal.reason)),
      );
    },
  });
  const { result } = setup(() => usePassSafetyTest());
  const sent = result.current.mutateAsync({
    id: "0192f3c0-0000-7000-8000-000000000007",
    testVersion: 1,
    passedAt: clearance.passedAt,
    answers: [],
  });
  await waitFor(() => expect(timeoutSpy).toHaveBeenCalledWith(PASS_SAFETY_TEST_TIMEOUT_MS));
  timeout.abort(new DOMException("Timed out", "TimeoutError"));
  await expect(sent).rejects.toMatchObject({ name: "TimeoutError" });
  expect(PASS_SAFETY_TEST_TIMEOUT_MS).toBe(20_000);
});

test("forgetRunningRound empties the cached running round only when it is that round", () => {
  const queryClient = createTestQueryClient();
  queryClient.setQueryData(getRunningRoundQueryKey(), { round });
  forgetRunningRound(queryClient, "0192f3c0-0000-7000-8000-0000000000ff");
  expect(queryClient.getQueryData(getRunningRoundQueryKey())).toEqual({ round });
  forgetRunningRound(queryClient, roundId);
  expect(queryClient.getQueryData(getRunningRoundQueryKey())).toEqual({ round: null });
});

test("usePassSafetyTest calls onSent with the body and the answer's Date, before onPassed", async () => {
  mockApi({
    "POST /api/safety-clearances": () =>
      Response.json(clearance, {
        status: 201,
        headers: { date: "Tue, 08 Dec 2026 10:00:00 GMT" },
      }),
  });
  const order: string[] = [];
  const onSent = vi.fn(() => void order.push("sent"));
  const onPassed = vi.fn(() => void order.push("passed"));
  const { result } = setup(() => usePassSafetyTest({ onSent, onPassed }));
  const body = {
    id: "0192f3c0-0000-7000-8000-000000000007",
    testVersion: 1,
    passedAt: clearance.passedAt,
    answers: [],
  };
  await act(() => result.current.mutateAsync(body));
  expect(onSent).toHaveBeenCalledWith({ body, answeredAt: "2026-12-08T10:00:00.000Z" });
  expect(order).toEqual(["sent", "passed"]);
});

test("usePassSafetyTest does not call onSent for a refused pass", async () => {
  mockApi({
    "POST /api/safety-clearances": () =>
      Response.json(
        { statusCode: 400, error: "Bad Request", message: "x", code: "invalid_request" },
        { status: 400 },
      ),
  });
  const onSent = vi.fn();
  const { result } = setup(() => usePassSafetyTest({ onSent }));
  await act(() =>
    result.current
      .mutateAsync({
        id: "0192f3c0-0000-7000-8000-000000000007",
        testVersion: 1,
        passedAt: clearance.passedAt,
        answers: [],
      })
      .catch(() => {}),
  );
  expect(onSent).not.toHaveBeenCalled();
});
