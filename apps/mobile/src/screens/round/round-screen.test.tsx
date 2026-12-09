import {
  appMapDrainsFixture,
  appMapFixture,
  meFixture,
  speciesFixture,
} from "@padvinder/contracts/fixtures";
import type { RoundDetail } from "@padvinder/contracts";
import { getRoundQueryKey } from "@padvinder/api-client";
import { mockFetch } from "@padvinder/api-client/testing";
import { DRAIN_TYPE_INSTRUCTIONS, formatTime } from "@padvinder/ui";
import { onlineManager } from "@tanstack/react-query";
import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, test, vi, type Mock } from "vitest";
import { resetFakeQueue, setFakeQueue } from "../../testing/fake-field-queue";
import { errorResponse, renderRoutes } from "../../testing/render-app";
import {
  ACCOUNT_ID,
  queuedCheck,
  ROUND_ID,
  roundDetail,
  routeDrains,
} from "../../testing/round-fixtures";
import { startRoundItem } from "../../lib/field-queue/field-writes";
import { serverCheck } from "../../lib/check-fixtures";
import { POSITION_RETRY_MS } from "./round-layout";

const { showToast, captureHandledError } = vi.hoisted(() => ({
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
vi.mock("@padvinder/ui", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@padvinder/ui")>()),
  showToast,
  captureHandledError,
}));
vi.mock("../../safety/safety-gate", () => ({
  useSafetyGate: () => ({ current: true, requireClearance: (next: () => void) => next() }),
}));
vi.mock("../../hooks/use-service-worker", () => ({
  useServiceWorker: () => ({ needRefresh: false, checking: false, applyUpdate: vi.fn() }),
}));

const [drain1, drain2] = routeDrains as [(typeof routeDrains)[0], (typeof routeDrains)[0]];
const drain5 = appMapDrainsFixture[4]!;
const organizationId = appMapFixture.organizations[0]!.id;

function answerRound(detail: RoundDetail | Response | (() => unknown)) {
  return mockFetch({
    "/api/me": meFixture,
    "/api/me/running-round": { round: null },
    "/api/map": appMapFixture,
    "/api/species": { species: speciesFixture },
    [`/api/organizations/${organizationId}/animal-suggestions`]: { suggestions: [] },
    [`/api/rounds/${ROUND_ID}`]: detail,
  });
}

let watchPosition: Mock<(onFix: PositionCallback, onError: PositionErrorCallback) => number>;
let requestWakeLock: Mock<(type: string) => Promise<{ release(): Promise<void> }>>;

beforeEach(() => {
  resetFakeQueue();
  showToast.mockReset();
  captureHandledError.mockReset();
  window.sessionStorage.clear();
  requestWakeLock = vi.fn(async () => ({ release: async () => {} }));
  Object.defineProperty(navigator, "wakeLock", {
    value: { request: requestWakeLock },
    configurable: true,
  });
});

/** A device whose position does not come until a test says so; without it there is none. */
function mockGeolocation() {
  watchPosition = vi.fn(() => 1);
  Object.defineProperty(navigator, "geolocation", {
    value: { watchPosition, clearWatch: vi.fn(), getCurrentPosition: vi.fn() },
    configurable: true,
  });
}

afterEach(() => {
  vi.useRealTimers();
  onlineManager.setOnline(true);
  Reflect.deleteProperty(navigator, "geolocation");
  Reflect.deleteProperty(navigator, "wakeLock");
});

const user = () => userEvent.setup();
const rowOf = (municipalId: string) =>
  screen.getByText(`Put ${municipalId}`, { selector: "span" }).closest("li")!;

test("shows n van m and the next drain; Controleer opens the check of this round", async () => {
  const detail = roundDetail();
  setFakeQueue({ items: [queuedCheck(drain1)] });
  answerRound(detail);
  const { router } = renderRoutes(["/", `/round/${ROUND_ID}`]);

  expect(
    await screen.findByText(`Gestart om ${formatTime(detail.round.startedAt)} · 1 van 3 putten`),
  ).toBeVisible();
  expect(screen.getByRole("heading", { name: "Rondje Noord" })).toBeVisible();
  const next = rowOf(drain2.municipalId);
  expect(next).toHaveAttribute("aria-current", "step");
  expect(screen.getByRole("button", { name: `Put ${drain2.id}` })).toHaveAttribute(
    "data-next",
    "true",
  );
  expect(screen.getByRole("button", { name: `Put ${drain1.id}` })).not.toHaveAttribute("data-next");

  await user().click(within(next).getByRole("button", { name: "Controleer" }));
  expect(router.state.location.pathname).toBe(`/round/${ROUND_ID}/check/${drain2.id}`);
  // The first drain of its type in this round: the instruction first.
  expect(await screen.findByText("Zo open je deze put")).toBeVisible();
});

test("the round loads the species when it opens, so a check without a connection has them", async () => {
  const { calls } = answerRound(roundDetail());
  renderRoutes(["/", `/round/${ROUND_ID}`]);
  await screen.findByRole("button", { name: "Stop ronde" });
  await waitFor(() => expect(calls).toContain("/api/species"));
});

test("the back gesture does nothing on the round screen", async () => {
  answerRound(roundDetail());
  const { router } = renderRoutes(["/", `/round/${ROUND_ID}`]);
  await screen.findByRole("button", { name: "Stop ronde" });

  await act(() => router.navigate(-1));
  expect(router.state.location.pathname).toBe(`/round/${ROUND_ID}`);
  expect(screen.getByRole("button", { name: "Stop ronde" })).toBeVisible();
  expect(screen.queryByRole("navigation")).not.toBeInTheDocument();
});

test("the map shows only the route's drains; a tap on one opens no sheet and pulses its row", async () => {
  const animate = vi.spyOn(Element.prototype, "animate");
  answerRound(roundDetail());
  const { router } = renderRoutes(["/", `/round/${ROUND_ID}`]);
  await screen.findByRole("button", { name: "Stop ronde" });

  // The organization's other drains are on the Kaart tab, not here.
  expect(screen.queryByRole("button", { name: `Put ${drain5.id}` })).toBeNull();
  await user().click(screen.getByRole("button", { name: `Put ${drain2.id}` }));
  expect(router.state.location.pathname).toBe(`/round/${ROUND_ID}`);
  expect(screen.queryByRole("region", { name: `Put ${drain2.municipalId}` })).toBeNull();
  await waitFor(() => expect(animate).toHaveBeenCalled());
  expect(animate.mock.contexts.at(-1)).toBe(rowOf(drain2.municipalId));
  animate.mockRestore();
});

test("after the last drain is checked the summary opens by itself and says so", async () => {
  const [, , drain3] = routeDrains;
  setFakeQueue({ items: [queuedCheck(drain1), queuedCheck(drain2)] });
  answerRound(roundDetail());
  const { router } = renderRoutes(["/", `/round/${ROUND_ID}`]);
  const u = user();

  await u.click(
    within(await waitFor(() => rowOf(drain3!.municipalId))).getByRole("button", {
      name: "Controleer",
    }),
  );
  // The instruction of the drain's type was not seen in this round yet.
  if (drain3!.type !== null && DRAIN_TYPE_INSTRUCTIONS[drain3!.type]) {
    await u.click(await screen.findByRole("button", { name: "Verder" }));
  }
  await u.click(await screen.findByRole("button", { name: /^Leeg/ }));
  await waitFor(() => expect(router.state.location.pathname).toBe(`/round/${ROUND_ID}/summary`));
  expect(screen.getByText("Je hebt alle putten gecontroleerd.", { exact: false })).toBeVisible();

  // Terug goes to the round, which stays where it is.
  await u.click(screen.getByRole("button", { name: "Terug" }));
  await waitFor(() => expect(router.state.location.pathname).toBe(`/round/${ROUND_ID}`));
  expect(screen.getByText(/· 3 van 3 putten$/)).toBeVisible();
});

test("on a regular transect the summary does not open by itself after the last drain", async () => {
  const [, , drain3] = routeDrains;
  setFakeQueue({ items: [queuedCheck(drain1), queuedCheck(drain2)] });
  const detail = roundDetail();
  answerRound({ ...detail, transect: { ...detail.transect, kind: "regular" } });
  const { router } = renderRoutes(["/", `/round/${ROUND_ID}`]);
  const u = user();

  await u.click(
    within(await waitFor(() => rowOf(drain3!.municipalId))).getByRole("button", {
      name: "Controleer",
    }),
  );
  if (drain3!.type !== null && DRAIN_TYPE_INSTRUCTIONS[drain3!.type]) {
    await u.click(await screen.findByRole("button", { name: "Verder" }));
  }
  await u.click(await screen.findByRole("button", { name: /^Leeg/ }));
  await waitFor(() => expect(screen.getByText(/· 3 van 3 putten$/)).toBeVisible());
  // On a drain route the summary opens a tick after this; give it ample time not to.
  await new Promise((resolve) => setTimeout(resolve, 100));
  expect(router.state.location.pathname).toBe(`/round/${ROUND_ID}`);
});

test("a round closed by the system closes the screen with its message", async () => {
  const detail = roundDetail({
    endedAt: new Date().toISOString(),
    endedBy: "system",
  });
  answerRound(detail);
  const { router } = renderRoutes(["/", `/round/${ROUND_ID}`]);

  await waitFor(() => expect(router.state.location.pathname).toBe("/"));
  expect(showToast).toHaveBeenCalledWith("Je ronde op Rondje Noord is automatisch gestopt.");
});

test("a check that leaves the queue stays on the list until the round's new answer is in", async () => {
  const item = queuedCheck(drain1);
  const body = item.request.body as { id: string; observedAt: string };
  setFakeQueue({ items: [item] });
  let detail = roundDetail();
  let release: () => void = () => {};
  const { calls } = answerRound(
    () =>
      new Promise((resolve) => {
        const answer = detail;
        release = () => resolve(answer);
        if (answer.checks.length === 0) resolve(answer);
      }),
  );
  renderRoutes(["/", `/round/${ROUND_ID}`]);
  expect(await screen.findByText(/· 1 van 3 putten$/)).toBeVisible();
  const fetchesBefore = calls.filter((path) => path === `/api/rounds/${ROUND_ID}`).length;

  // The server has the check now; its answer takes a while.
  detail = {
    ...detail,
    checks: [
      serverCheck({
        id: body.id,
        drainId: drain1.id,
        roundId: ROUND_ID,
        observedAt: body.observedAt,
        outcome: "empty",
        animals: [],
        mayChangeUntil: new Date(Date.now() + 60 * 60 * 1000).toISOString(),
      }),
    ],
  };
  act(() => setFakeQueue({ items: [] }));
  expect(screen.getByText(/· 1 van 3 putten$/)).toBeVisible();
  expect(rowOf(drain1.municipalId)).toHaveTextContent("Leeg");
  await waitFor(() =>
    expect(calls.filter((path) => path === `/api/rounds/${ROUND_ID}`).length).toBeGreaterThan(
      fetchesBefore,
    ),
  );

  await act(async () => release());
  expect(screen.getByText(/· 1 van 3 putten$/)).toBeVisible();
  expect(rowOf(drain1.municipalId)).toHaveTextContent("Leeg");
});

test("a sent check stays on the list when the round's refetch fails, until an answer shows it", async () => {
  const item = queuedCheck(drain1);
  const body = item.request.body as { id: string; observedAt: string };
  setFakeQueue({ items: [item] });
  let answer: () => unknown = () => roundDetail();
  answerRound(() => answer());
  const { client } = renderRoutes(["/", `/round/${ROUND_ID}`]);
  expect(await screen.findByText(/· 1 van 3 putten$/)).toBeVisible();
  const roundState = () => client.getQueryState(getRoundQueryKey({ path: { roundId: ROUND_ID } }));

  // An answer the round query does not retry, so the refetch fails at once.
  answer = () => errorResponse(403, "not_allowed");
  act(() => setFakeQueue({ items: [] }));
  await waitFor(() => expect(roundState()?.status).toBe("error"));
  expect(screen.getByText(/· 1 van 3 putten$/)).toBeVisible();
  expect(rowOf(drain1.municipalId)).toHaveTextContent("Leeg");

  answer = () => ({
    ...roundDetail(),
    checks: [
      serverCheck({
        id: body.id,
        drainId: drain1.id,
        roundId: ROUND_ID,
        observedAt: body.observedAt,
        outcome: "empty",
        animals: [],
        mayChangeUntil: new Date(Date.now() + 60 * 60 * 1000).toISOString(),
      }),
    ],
  });
  await act(() =>
    client.refetchQueries({ queryKey: getRoundQueryKey({ path: { roundId: ROUND_ID } }) }),
  );
  await waitFor(() => expect(roundState()?.status).toBe("success"));
  expect(screen.getByText(/· 1 van 3 putten$/)).toBeVisible();
  expect(rowOf(drain1.municipalId)).toHaveTextContent("Leeg");
});

test("while the start waits in the queue it says Ronde wordt gestart… and asks until the round is there", async () => {
  setFakeQueue({
    items: [
      startRoundItem(
        ACCOUNT_ID,
        {
          id: ROUND_ID,
          transectId: roundDetail().transect.id,
          startedAt: new Date().toISOString(),
        },
        { roundId: ROUND_ID, transectName: "Rondje Noord" },
      ),
    ],
  });
  let known = false;
  answerRound(() => (known ? roundDetail() : errorResponse(404, "not_found")));
  renderRoutes(["/", `/round/${ROUND_ID}`]);
  expect(await screen.findByText("Ronde wordt gestart…")).toBeVisible();

  known = true;
  expect(
    await screen.findByRole("button", { name: "Stop ronde" }, { timeout: 3000 }),
  ).toBeVisible();
});

test("a refused start leaves the round screen", async () => {
  const start = startRoundItem(
    ACCOUNT_ID,
    { id: ROUND_ID, transectId: roundDetail().transect.id, startedAt: new Date().toISOString() },
    { roundId: ROUND_ID, transectName: "Rondje Noord" },
  );
  setFakeQueue({
    items: [{ ...start, state: "refused", refusal: { status: 403, code: "not_allowed" } }],
  });
  answerRound(errorResponse(404, "not_found"));
  const { router } = renderRoutes(["/", `/round/${ROUND_ID}`]);
  await waitFor(() => expect(router.state.location.pathname).toBe("/"));
  expect(showToast).not.toHaveBeenCalled();
});

test("a round stopped elsewhere closes the screen with Je ronde is gestopt.", async () => {
  answerRound(roundDetail({ endedAt: new Date().toISOString(), endedBy: "person" }));
  const { router } = renderRoutes(["/", `/round/${ROUND_ID}`]);
  await waitFor(() => expect(router.state.location.pathname).toBe("/"));
  expect(showToast).toHaveBeenCalledWith("Je ronde is gestopt.");
});

test("the round takes the wake lock and starts the position watch when it opens", async () => {
  mockGeolocation();
  answerRound(roundDetail());
  renderRoutes(["/", `/round/${ROUND_ID}`]);
  await screen.findByRole("button", { name: "Stop ronde" });
  await waitFor(() => expect(requestWakeLock).toHaveBeenCalledWith("screen"));
  expect(watchPosition).toHaveBeenCalledTimes(1);
});

test("a position that did not come starts the watch again after a while", async () => {
  mockGeolocation();
  answerRound(roundDetail());
  renderRoutes(["/", `/round/${ROUND_ID}`]);
  await screen.findByRole("button", { name: "Stop ronde" });
  expect(watchPosition).toHaveBeenCalledTimes(1);

  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"], shouldClearNativeTimers: true });
  const onError = watchPosition.mock.calls[0]![1];
  act(() => onError({ code: 2, message: "unavailable" } as GeolocationPositionError));
  act(() => vi.advanceTimersByTime(POSITION_RETRY_MS - 1));
  expect(watchPosition).toHaveBeenCalledTimes(1);
  act(() => vi.advanceTimersByTime(1));
  expect(watchPosition).toHaveBeenCalledTimes(2);
});

test("a denied position is not asked again", async () => {
  mockGeolocation();
  answerRound(roundDetail());
  renderRoutes(["/", `/round/${ROUND_ID}`]);
  await screen.findByRole("button", { name: "Stop ronde" });

  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"], shouldClearNativeTimers: true });
  const onError = watchPosition.mock.calls[0]![1];
  act(() => onError({ code: 1, message: "denied" } as GeolocationPositionError));
  act(() => vi.advanceTimersByTime(POSITION_RETRY_MS * 2));
  expect(watchPosition).toHaveBeenCalledTimes(1);
});

test("after Niet nu at Start ronde the watch waits for Mijn locatie", async () => {
  mockGeolocation();
  answerRound(roundDetail());
  renderRoutes(["/", { pathname: `/round/${ROUND_ID}`, state: { locationDeclined: true } }]);
  await screen.findByRole("button", { name: "Stop ronde" });
  act(() => document.dispatchEvent(new Event("visibilitychange")));
  expect(watchPosition).not.toHaveBeenCalled();

  await user().click(screen.getByRole("button", { name: "Mijn locatie" }));
  expect(watchPosition).toHaveBeenCalledTimes(1);
});

test("a sent check of the round opens for a change without a connection", async () => {
  const check = serverCheck({
    id: "01a3f1c0-5a10-7e01-8a01-0a1b2c3d4e99",
    drainId: drain1.id,
    roundId: ROUND_ID,
    observedAt: new Date(Date.now() - 10 * 60 * 1000).toISOString(),
    outcome: "empty",
    animals: [],
    mayChangeUntil: new Date(Date.now() + 60 * 60 * 1000).toISOString(),
  });
  answerRound({ ...roundDetail(), checks: [check] });
  const { router } = renderRoutes(["/", `/round/${ROUND_ID}`]);
  await screen.findByRole("button", { name: "Stop ronde" });
  await waitFor(() => expect(screen.queryByText("Laden")).not.toBeInTheDocument());

  act(() => onlineManager.setOnline(false));
  await user().click(
    within(rowOf(drain1.municipalId)).getByRole("button", {
      name: `Wijzig je controle van put ${drain1.municipalId}`,
    }),
  );
  expect(router.state.location.pathname).toBe(`/round/${ROUND_ID}/checks/${check.id}/edit`);
  expect(await screen.findByRole("button", { name: "Verwijder" })).toBeVisible();
});

test("an unknown round waits for the queue to load before it leaves", async () => {
  setFakeQueue({ loaded: false });
  answerRound(errorResponse(404, "not_found"));
  const { client, router } = renderRoutes(["/", `/round/${ROUND_ID}`]);
  await waitFor(() =>
    expect(client.getQueryState(getRoundQueryKey({ path: { roundId: ROUND_ID } }))?.status).toBe(
      "error",
    ),
  );
  expect(router.state.location.pathname).toBe(`/round/${ROUND_ID}`);

  act(() => setFakeQueue({ loaded: true }));
  await waitFor(() => expect(router.state.location.pathname).toBe("/"));
});
