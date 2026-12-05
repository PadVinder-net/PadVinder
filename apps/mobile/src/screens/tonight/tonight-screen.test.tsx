import type { AppMap, AppMapTransect } from "@padvinder/contracts";
import { appMapFixture, appMapTransectsFixture, meFixture } from "@padvinder/contracts/fixtures";
import { getRunningRoundQueryKey } from "@padvinder/api-client";
import { createTestQueryClient, mockFetch } from "@padvinder/api-client/testing";
import { act, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { startRoundItem } from "../../lib/field-queue/field-writes";
import { resetFakeQueue, setFakeQueue } from "../../testing/fake-field-queue";
import { renderRoutes } from "../../testing/render-app";
import {
  ACCOUNT_ID,
  queuedCheck,
  ROUND_ID,
  roundDetail,
  routeDrains,
} from "../../testing/round-fixtures";

const gate = vi.hoisted(() => ({ current: true, requireClearance: vi.fn(), openTest: vi.fn() }));
vi.mock("../../lib/field-queue/field-queue-provider", async () => {
  const { fakeFieldQueueModule } = await import("../../testing/fake-field-queue");
  return fakeFieldQueueModule;
});
vi.mock("@padvinder/ui/map", async () => {
  const { mapModuleWithStub } = await import("../../testing/map-view-stub");
  return mapModuleWithStub();
});
vi.mock("../../safety/safety-gate", () => ({ useSafetyGate: () => gate }));
vi.mock("../../hooks/use-service-worker", () => ({
  useServiceWorker: () => ({ needRefresh: false, checking: false, applyUpdate: vi.fn() }),
}));

const ownGroup = meFixture.memberships[0]!.workingGroup;
const own = (route: AppMapTransect, over: Partial<AppMapTransect> = {}): AppMapTransect => ({
  ...route,
  workingGroup: { id: ownGroup.id, name: ownGroup.name },
  ...over,
});
const [noord, stations] = appMapTransectsFixture as [AppMapTransect, AppMapTransect];

function mapOf(...transects: AppMapTransect[]): AppMap {
  return { organizations: [{ ...appMapFixture.organizations[0]!, transects }] };
}

let map: AppMap;
let runningAnswer: unknown;

beforeEach(() => {
  resetFakeQueue();
  localStorage.clear();
  sessionStorage.clear();
  gate.current = true;
  gate.openTest.mockClear();
  map = mapOf(
    own(noord, { checkStatus: { status: "recentlyChecked", decidingAttemptAt: null } }),
    own(stations, { name: "Aaldijk" }),
  );
  runningAnswer = { round: null };
  mockFetch({
    "/api/me": meFixture,
    "/api/me/running-round": () => runningAnswer,
    "/api/map": () => map,
    [`/api/rounds/${ROUND_ID}`]: roundDetail(),
  });
});

afterEach(() => vi.restoreAllMocks());

test("cards in the order of status, a tap opens the route on the Kaart tab", async () => {
  const { router } = renderRoutes(["/"]);
  const cards = await screen.findAllByRole("button", { name: /Aaldijk|Rondje Noord/ });
  expect(cards.map((card) => card.textContent)).toEqual([
    expect.stringContaining("Aaldijk"),
    expect.stringContaining("Rondje Noord"),
  ]);
  await userEvent.click(cards[1]!);
  await waitFor(() => expect(router.state.location.pathname).toBe("/map"));
  expect(router.state.location.search).toBe(`?transect=${noord.id}`);
});

test("without routes: the empty text", async () => {
  map = mapOf(stations);
  renderRoutes(["/"]);
  expect(await screen.findByText("Je werkgroepen hebben nog geen puttenroutes.")).toBeVisible();
});

test("without a clearance: the test comes first, Start opens it", async () => {
  gate.current = false;
  renderRoutes(["/"]);
  expect(await screen.findByText("Doe eerst de veiligheidstoets")).toBeVisible();
  expect(screen.getByText("Daarna mag je putten controleren.")).toBeVisible();
  await userEvent.click(screen.getByRole("button", { name: "Start" }));
  expect(gate.openTest).toHaveBeenCalledTimes(1);
});

test("with a clearance there is no test bar", async () => {
  renderRoutes(["/"]);
  await screen.findByText("Aaldijk");
  expect(screen.queryByText("Doe eerst de veiligheidstoets")).toBeNull();
});

function withRunningRound() {
  const client = createTestQueryClient();
  const detail = roundDetail();
  client.setQueryData(getRunningRoundQueryKey(), {
    round: { ...detail.round, transectName: "Rondje Noord" },
  });
  runningAnswer = new Promise(() => {});
  return client;
}

test("a running round: where, since when, how far; Ga verder opens it", async () => {
  setFakeQueue({ items: [queuedCheck(routeDrains[0]!)] });
  const { router } = renderRoutes(["/"], withRunningRound());
  expect(await screen.findByText("Je loopt Rondje Noord")).toBeVisible();
  expect(await screen.findByText(/^sinds \d\d:\d\d · 1 van 3$/)).toBeVisible();
  await userEvent.click(screen.getByRole("button", { name: "Ga verder" }));
  await waitFor(() => expect(router.state.location.pathname).toBe(`/round/${ROUND_ID}`));
});

test("a start still in the queue counts as a running round", async () => {
  mockFetch({
    "/api/me": meFixture,
    "/api/me/running-round": () => runningAnswer,
    "/api/map": () => map,
  });
  setFakeQueue({
    items: [
      startRoundItem(
        ACCOUNT_ID,
        { id: ROUND_ID, transectId: noord.id, startedAt: new Date().toISOString() },
        { roundId: ROUND_ID, transectName: "Rondje Noord" },
      ),
    ],
  });
  renderRoutes(["/"]);
  expect(await screen.findByText("Je loopt Rondje Noord")).toBeVisible();
  expect(await screen.findByText(/^sinds \d\d:\d\d$/)).toBeVisible();
});

test("no running round bar without a running round", async () => {
  renderRoutes(["/"]);
  await screen.findByText("Aaldijk");
  expect(screen.queryByRole("button", { name: "Ga verder" })).toBeNull();
});

test("the waiting-checks notice follows the queue, not the history state", async () => {
  const { router } = renderRoutes(["/"]);
  await screen.findByText("Aaldijk");
  await act(() => router.navigate("/", { state: { waitingChecks: 5 } }));
  expect(screen.queryByText(/moet nog verzonden|moeten nog verzonden/)).toBeNull();

  act(() => setFakeQueue({ items: [queuedCheck(routeDrains[0]!)] }));
  expect(await screen.findByText(/1 controle moet nog verzonden worden\./)).toBeVisible();
  act(() => setFakeQueue({ items: [queuedCheck(routeDrains[0]!), queuedCheck(routeDrains[1]!)] }));
  expect(await screen.findByText(/2 controles moeten nog verzonden worden\./)).toBeVisible();
  expect(screen.getByText(/Open PadVinder als je weer verbinding hebt\./)).toBeVisible();

  act(() => setFakeQueue({ items: [] }));
  await waitFor(() => expect(screen.queryByText(/moeten nog verzonden/)).toBeNull());
});

test("checks waiting in the queue show no notice when Bevestig did not send us here", async () => {
  setFakeQueue({ items: [queuedCheck(routeDrains[0]!)] });
  renderRoutes(["/"]);
  await screen.findByText("Aaldijk");
  expect(screen.queryByText(/moet nog verzonden/)).toBeNull();
});
