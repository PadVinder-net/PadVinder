import type { StartRoundRequest, StopRoundRequest } from "@padvinder/contracts";
import { appMapFixture, appMapTransectsFixture, meFixture } from "@padvinder/contracts/fixtures";
import { getRunningRoundQueryKey } from "@padvinder/api-client";
import { createTestQueryClient, mockFetch } from "@padvinder/api-client/testing";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { startRoundItem } from "../../lib/field-queue/field-writes";
import { resetFakeQueue, setFakeQueue, fakeEnqueue } from "../../testing/fake-field-queue";
import { renderRoutes } from "../../testing/render-app";
import {
  ACCOUNT_ID,
  ROUND_ID,
  roundDetail,
  waitForRunningRoundAnswer,
} from "../../testing/round-fixtures";
import { wasStoppedHere } from "./use-reopen-running-round";

const { requireClearance, showToast, captureHandledError } = vi.hoisted(() => ({
  requireClearance: vi.fn((next: () => void) => next()),
  showToast: vi.fn(),
  captureHandledError: vi.fn(),
}));
vi.mock("../../lib/field-queue/field-queue-provider", async () => {
  const { fakeFieldQueueModule } = await import("../../testing/fake-field-queue");
  return fakeFieldQueueModule;
});
vi.mock("@padvinder/ui/map", async () => {
  const { mapModuleWithStub } = await import("../../testing/map-view-stub");
  return mapModuleWithStub();
});
vi.mock("../../safety/safety-gate", () => ({
  useSafetyGate: () => ({ current: true, requireClearance }),
}));
vi.mock("../../hooks/use-service-worker", () => ({
  useServiceWorker: () => ({ needRefresh: false, checking: false, applyUpdate: vi.fn() }),
}));
vi.mock("@padvinder/ui", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@padvinder/ui")>()),
  showToast,
  captureHandledError,
}));

const rondjeNoord = appMapTransectsFixture[0]!;
const detail = roundDetail();
const running = { round: { ...detail.round, transectName: "Rondje Noord" } };
const introKey = "padvinder.location-intro-shown";
const offlineText = "Je bent offline. Start de ronde als je weer verbinding hebt.";

let runningAnswer: unknown;
let onLine = true;
let getCurrentPosition: ReturnType<typeof vi.fn>;

beforeEach(() => {
  resetFakeQueue();
  localStorage.clear();
  sessionStorage.clear();
  localStorage.setItem(introKey, "1");
  requireClearance.mockClear();
  requireClearance.mockImplementation((next) => next());
  showToast.mockClear();
  captureHandledError.mockClear();
  runningAnswer = { round: null };
  onLine = true;
  vi.spyOn(navigator, "onLine", "get").mockImplementation(() => onLine);
  getCurrentPosition = vi.fn();
  Object.defineProperty(navigator, "geolocation", {
    value: { getCurrentPosition, watchPosition: vi.fn(() => 1), clearWatch: vi.fn() },
    configurable: true,
  });
  mockFetch({
    "/api/me": meFixture,
    "/api/me/running-round": () => runningAnswer,
    "/api/map": appMapFixture,
    [`/api/rounds/${ROUND_ID}`]: detail,
  });
});

afterEach(() => {
  vi.restoreAllMocks();
  window.dispatchEvent(new Event("online"));
  Reflect.deleteProperty(navigator, "geolocation");
});

/**
 * The running round is in the cache while its question stays unanswered, so the app does not
 * open the round screen by itself (it would, for an answered running round).
 */
function withRunningRound() {
  const client = createTestQueryClient();
  client.setQueryData(getRunningRoundQueryKey(), running);
  runningAnswer = new Promise(() => {});
  return client;
}

async function openRouteSheet(client = createTestQueryClient()) {
  const view = renderRoutes(["/map"], client);
  if (client.getQueryData(getRunningRoundQueryKey()) === undefined) {
    await waitForRunningRoundAnswer(view.client);
  }
  await userEvent.click(await screen.findByRole("button", { name: `Traject ${rondjeNoord.id}` }));
  const sheet = await screen.findByRole("region", { name: "Rondje Noord" });
  return { ...view, sheet };
}

const startButton = (sheet: HTMLElement) =>
  within(sheet).getByRole("button", { name: "Start ronde" });

test("without a clearance the gate decides; passing it starts the round", async () => {
  let passed: (() => void) | null = null;
  requireClearance.mockImplementation((next) => {
    passed = next;
  });
  const { router, sheet } = await openRouteSheet();
  await userEvent.click(startButton(sheet));
  expect(fakeEnqueue).not.toHaveBeenCalled();
  expect(router.state.location.pathname).toBe("/map");

  passed!();
  await waitFor(() => expect(fakeEnqueue).toHaveBeenCalledTimes(1));
  const item = fakeEnqueue.mock.calls[0]![0];
  const body = item.request.body as StartRoundRequest;
  expect(item.kind).toBe("round.start");
  expect(body.transectId).toBe(rondjeNoord.id);
  expect(item.subject).toEqual({ roundId: body.id, transectName: "Rondje Noord" });
  expect(Date.now() - Date.parse(body.startedAt)).toBeLessThan(5000);
  await waitFor(() => expect(router.state.location.pathname).toBe(`/round/${body.id}`));
});

test("a running round asks first; Annuleer starts nothing", async () => {
  const { sheet } = await openRouteSheet(withRunningRound());
  await userEvent.click(startButton(sheet));
  expect(
    await screen.findByText("Je loopt nog Rondje Noord. Wil je die ronde stoppen?"),
  ).toBeVisible();
  await userEvent.click(screen.getByRole("button", { name: "Annuleer" }));
  expect(fakeEnqueue).not.toHaveBeenCalled();
  expect(screen.queryByText("Je loopt nog Rondje Noord. Wil je die ronde stoppen?")).toBeNull();
  const again = await screen.findByRole("region", { name: "Rondje Noord" });
  expect(startButton(again)).toBeVisible();
});

test("Stop die ronde queues the stop, then starts the new round", async () => {
  const { router, sheet } = await openRouteSheet(withRunningRound());
  await userEvent.click(startButton(sheet));
  await userEvent.click(await screen.findByRole("button", { name: "Stop die ronde" }));

  await waitFor(() => expect(fakeEnqueue).toHaveBeenCalledTimes(2));
  const stop = fakeEnqueue.mock.calls[0]![0];
  expect(stop.kind).toBe("round.stop");
  expect(stop.request.path).toBe(`/api/rounds/${ROUND_ID}/stop`);
  expect(Date.parse((stop.request.body as StopRoundRequest).endedAt)).not.toBeNaN();
  expect(stop.subject).toEqual({ roundId: ROUND_ID, transectName: "Rondje Noord" });
  expect(wasStoppedHere(ROUND_ID)).toBe(true);
  const start = fakeEnqueue.mock.calls[1]![0];
  expect(start.kind).toBe("round.start");
  const id = (start.request.body as StartRoundRequest).id;
  expect(id).not.toBe(ROUND_ID);
  await waitFor(() => expect(router.state.location.pathname).toBe(`/round/${id}`));
});

test("a waiting start without its stop counts as a running round", async () => {
  setFakeQueue({
    items: [
      startRoundItem(
        ACCOUNT_ID,
        { id: ROUND_ID, transectId: rondjeNoord.id, startedAt: new Date().toISOString() },
        { roundId: ROUND_ID, transectName: "Rondje Noord" },
      ),
    ],
  });
  const { sheet } = await openRouteSheet();
  await userEvent.click(startButton(sheet));
  expect(
    await screen.findByText("Je loopt nog Rondje Noord. Wil je die ronde stoppen?"),
  ).toBeVisible();
});

test("offline refuses with the text and queues nothing", async () => {
  const { router, sheet } = await openRouteSheet();
  onLine = false;
  window.dispatchEvent(new Event("offline"));
  await userEvent.click(startButton(sheet));
  expect(showToast).toHaveBeenCalledWith(offlineText);
  expect(fakeEnqueue).not.toHaveBeenCalled();
  expect(router.state.location.pathname).toBe("/map");
});

test("the intro shows once: accepting asks for the position once, then the round starts", async () => {
  localStorage.removeItem(introKey);
  const { router, sheet } = await openRouteSheet();
  await userEvent.click(startButton(sheet));
  expect(fakeEnqueue).not.toHaveBeenCalled();
  expect(getCurrentPosition).not.toHaveBeenCalled();

  await userEvent.click(await screen.findByRole("button", { name: "Toon mijn locatie" }));
  expect(getCurrentPosition).toHaveBeenCalledTimes(1);
  expect(localStorage.getItem(introKey)).toBe("1");
  await waitFor(() => expect(fakeEnqueue).toHaveBeenCalledTimes(1));
  await waitFor(() => expect(router.state.location.pathname).toMatch(/^\/round\//));
  expect(router.state.location.state).toBeNull();
});

test("the location intro comes before the offline refusal", async () => {
  localStorage.removeItem(introKey);
  const { router, sheet } = await openRouteSheet();
  onLine = false;
  window.dispatchEvent(new Event("offline"));
  await userEvent.click(startButton(sheet));
  expect(showToast).not.toHaveBeenCalled();
  await userEvent.click(await screen.findByRole("button", { name: "Niet nu" }));
  expect(showToast).toHaveBeenCalledWith(offlineText);
  expect(fakeEnqueue).not.toHaveBeenCalled();
  expect(router.state.location.pathname).toBe("/map");
});

test("Niet nu in the intro asks nothing and starts the round without its position watch", async () => {
  localStorage.removeItem(introKey);
  const { router, sheet } = await openRouteSheet();
  await userEvent.click(startButton(sheet));
  await userEvent.click(await screen.findByRole("button", { name: "Niet nu" }));
  expect(getCurrentPosition).not.toHaveBeenCalled();
  expect(localStorage.getItem(introKey)).toBe("1");
  await waitFor(() => expect(fakeEnqueue).toHaveBeenCalledTimes(1));
  await waitFor(() => expect(router.state.location.pathname).toMatch(/^\/round\//));
  expect(router.state.location.state).toEqual({ locationDeclined: true });
});

test("a queue that cannot store the start leaves the person on the map with a message", async () => {
  fakeEnqueue.mockRejectedValue(new Error("IndexedDB failed"));
  const { router, sheet } = await openRouteSheet();
  await userEvent.click(startButton(sheet));
  await waitFor(() =>
    expect(showToast).toHaveBeenCalledWith("Je ronde is niet gestart. Probeer het opnieuw."),
  );
  expect(captureHandledError).toHaveBeenCalledTimes(1);
  expect(router.state.location.pathname).toBe("/map");
});

test("a failed stop does not go on to start", async () => {
  const { router, sheet } = await openRouteSheet(withRunningRound());
  await userEvent.click(startButton(sheet));
  fakeEnqueue.mockRejectedValue(new Error("IndexedDB failed"));
  await userEvent.click(await screen.findByRole("button", { name: "Stop die ronde" }));
  await waitFor(() =>
    expect(showToast).toHaveBeenCalledWith("Je ronde is niet gestopt. Probeer het opnieuw."),
  );
  expect(fakeEnqueue).toHaveBeenCalledTimes(1);
  expect(router.state.location.pathname).toBe("/map");
});
