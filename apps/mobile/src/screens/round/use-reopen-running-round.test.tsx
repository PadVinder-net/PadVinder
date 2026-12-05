import { appMapFixture, meFixture, speciesFixture } from "@padvinder/contracts/fixtures";
import { mockFetch } from "@padvinder/api-client/testing";
import { act, screen, waitFor } from "@testing-library/react";
import { beforeEach, expect, test, vi } from "vitest";
import { stopRoundItem } from "../../lib/field-queue/field-writes";
import { resetFakeQueue, setFakeQueue } from "../../testing/fake-field-queue";
import { renderRoutes } from "../../testing/render-app";
import { ACCOUNT_ID, ROUND_ID, roundDetail } from "../../testing/round-fixtures";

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
  const { router } = renderRoutes(["/map"]);
  await waitFor(() => expect(screen.getByRole("link", { name: "Kaart" })).toBeVisible());
  await new Promise((resolve) => setTimeout(resolve, 20));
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
  const { router } = renderRoutes(["/"]);
  const visited: string[] = [];
  router.subscribe((state) => visited.push(state.location.pathname));
  await screen.findByRole("heading", { name: "Vanavond" });
  bringToFront();
  await waitFor(() => expect(runningAsked).toBeGreaterThanOrEqual(2));
  await new Promise((resolve) => setTimeout(resolve, 50));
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
