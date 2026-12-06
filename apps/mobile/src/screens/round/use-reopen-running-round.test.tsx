import { appMapFixture, meFixture, speciesFixture } from "@padvinder/contracts/fixtures";
import { createTestQueryClient, mockFetch } from "@padvinder/api-client/testing";
import { getRoundQueryKey, getRunningRoundQueryKey } from "@padvinder/api-client";
import { onlineManager } from "@tanstack/react-query";
import { act, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { stopRoundItem } from "../../lib/field-queue/field-writes";
import { resetFakeQueue, setFakeQueue } from "../../testing/fake-field-queue";
import { renderRoutes } from "../../testing/render-app";
import {
  ACCOUNT_ID,
  ROUND_ID,
  roundDetail,
  waitForRunningRoundAnswer,
} from "../../testing/round-fixtures";
import { markRoundStopped, wasStoppedHere } from "./use-reopen-running-round";

vi.mock("../../lib/field-queue/field-queue-provider", async () => {
  const { fakeFieldQueueModule } = await import("../../testing/fake-field-queue");
  return fakeFieldQueueModule;
});
vi.mock("@padvinder/ui/map", async () => {
  const { mapModuleWithStub } = await import("../../testing/map-view-stub");
  return mapModuleWithStub();
});
vi.mock("../../safety/safety-gate", () => ({
  useSafetyGate: () => ({ current: true, requireClearance: (next: () => void) => next() }),
}));
vi.mock("../../hooks/use-service-worker", () => ({
  useServiceWorker: () => ({ needRefresh: false, checking: false, applyUpdate: vi.fn() }),
}));

const detail = roundDetail();
const running = { round: { ...detail.round, transectName: "Rondje Noord" } };
let runningAnswer: () => unknown;
let runningAsked = 0;

beforeEach(() => {
  resetFakeQueue();
  window.sessionStorage.clear();
  runningAnswer = () => running;
  runningAsked = 0;
  mockFetch({
    "/api/me": meFixture,
    "/api/me/running-round": () => {
      runningAsked += 1;
      return runningAnswer();
    },
    "/api/map": appMapFixture,
    "/api/species": { species: speciesFixture },
    [`/api/rounds/${ROUND_ID}`]: detail,
  });
});

function bringToFront() {
  act(() => document.dispatchEvent(new Event("visibilitychange")));
}

test("reopens the running round when the app comes to the front", async () => {
  runningAnswer = () => ({ round: null });
  const { router, client } = renderRoutes(["/map"]);
  await waitForRunningRoundAnswer(client);
  expect(router.state.location.pathname).toBe("/map");

  runningAnswer = () => running;
  bringToFront();
  await waitFor(() => expect(router.state.location.pathname).toBe(`/round/${ROUND_ID}`));
  expect(await screen.findByRole("button", { name: "Stop ronde" })).toBeVisible();
});

test("does not reopen a round whose stop waits in the queue", async () => {
  setFakeQueue({
    items: [
      stopRoundItem(
        ACCOUNT_ID,
        ROUND_ID,
        { endedAt: new Date().toISOString() },
        { roundId: ROUND_ID, transectName: "Rondje Noord" },
      ),
    ],
  });
  const { router, client } = renderRoutes(["/"]);
  const visited: string[] = [];
  router.subscribe((state) => visited.push(state.location.pathname));
  await waitForRunningRoundAnswer(client);
  const first = client.getQueryState(getRunningRoundQueryKey())!.dataUpdatedAt;
  bringToFront();
  await waitFor(() => expect(runningAsked).toBeGreaterThanOrEqual(2));
  await waitForRunningRoundAnswer(client, first - 1);
  expect(visited.filter((path) => path.startsWith("/round/"))).toEqual([]);
  expect(router.state.location.pathname).toBe("/");
});

test("offline, Vanavond says the round goes on, and the round opens once the connection is back", async () => {
  runningAnswer = () => {
    throw new TypeError("Failed to fetch");
  };
  const { router } = renderRoutes(["/"]);
  expect(await screen.findByText("Je bent offline.")).toBeVisible();
  expect(screen.getByText("Je ronde gaat verder als je weer verbinding hebt.")).toBeVisible();

  runningAnswer = () => running;
  act(() => window.dispatchEvent(new Event("online")));
  await waitFor(() => expect(router.state.location.pathname).toBe(`/round/${ROUND_ID}`));
});

test("a round whose stop was refused opens again, though it was stopped here", async () => {
  markRoundStopped(ROUND_ID);
  const stop = stopRoundItem(
    ACCOUNT_ID,
    ROUND_ID,
    { endedAt: new Date().toISOString() },
    { roundId: ROUND_ID, transectName: "Rondje Noord" },
  );
  setFakeQueue({
    items: [{ ...stop, state: "refused", refusal: { status: 409, code: "round_ahead" } }],
  });
  const { router } = renderRoutes(["/"]);
  await waitFor(() => expect(router.state.location.pathname).toBe(`/round/${ROUND_ID}`));
  expect(await screen.findByRole("button", { name: "Stop ronde" })).toBeVisible();
  expect(wasStoppedHere(ROUND_ID)).toBe(false);
});

test("waits for the queue to be read before it opens a round", async () => {
  setFakeQueue({ loaded: false });
  const { router, client } = renderRoutes(["/"]);
  const visited: string[] = [];
  router.subscribe((state) => visited.push(state.location.pathname));
  await waitForRunningRoundAnswer(client);
  expect(visited).toEqual([]);

  act(() => setFakeQueue({ loaded: true }));
  await waitFor(() => expect(router.state.location.pathname).toBe(`/round/${ROUND_ID}`));
});

describe("without a connection", () => {
  afterEach(() => {
    goOnline(true);
  });

  test("a round found ended does not open again from the cached running round", async () => {
    goOnline(false);
    const client = createTestQueryClient();
    client.setQueryData(getRunningRoundQueryKey(), running);
    client.setQueryData(getRoundQueryKey({ path: { roundId: ROUND_ID } }), {
      ...detail,
      round: { ...detail.round, endedAt: new Date().toISOString(), endedBy: "system" },
    });
    const { router } = renderRoutes(["/", `/round/${ROUND_ID}`], client);
    const visited: string[] = [];
    router.subscribe((state) => visited.push(state.location.pathname));

    await waitFor(() => expect(router.state.location.pathname).toBe("/"));
    await waitFor(() =>
      expect(client.getQueryData(getRunningRoundQueryKey())).toEqual({ round: null }),
    );
    await screen.findByRole("heading", { name: "Vanavond" });
    const afterLeaving = visited.slice(visited.indexOf("/"));
    expect(afterLeaving.filter((path) => path.startsWith("/round/"))).toEqual([]);
  });

  test("a cached running round does not open while its question waits for the connection", async () => {
    goOnline(false);
    const client = createTestQueryClient();
    client.setQueryData(getRunningRoundQueryKey(), running);
    // Older than any answer, so the query asks again on mount and pauses.
    client.invalidateQueries({ queryKey: getRunningRoundQueryKey() });
    const { router } = renderRoutes(["/"], client);
    expect(
      await screen.findByText("Je ronde gaat verder als je weer verbinding hebt."),
    ).toBeVisible();
    expect(client.getQueryState(getRunningRoundQueryKey())?.fetchStatus).toBe("paused");
    expect(router.state.location.pathname).toBe("/");
  });
});

/** As the browser does: `navigator.onLine` and its event, which TanStack Query's online
 *  manager hears only once a client is mounted; so it is told directly too. */
function goOnline(value: boolean) {
  Object.defineProperty(navigator, "onLine", { configurable: true, get: () => value });
  window.dispatchEvent(new Event(value ? "online" : "offline"));
  onlineManager.setOnline(value);
}
