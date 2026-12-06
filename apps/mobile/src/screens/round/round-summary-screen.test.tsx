import { appMapFixture, meFixture, speciesFixture } from "@padvinder/contracts/fixtures";
import { mockFetch } from "@padvinder/api-client/testing";
import { act, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, test, vi } from "vitest";
import { stopRoundPath } from "../../lib/field-queue/field-writes";
import type { FieldQueueItem } from "../../lib/field-queue/queue-item";
import { fakeEnqueue, resetFakeQueue, setFakeQueue } from "../../testing/fake-field-queue";
import { renderRoutes } from "../../testing/render-app";
import {
  queuedCheck,
  ROUND_ID,
  roundDetail,
  routeDrains,
  waitForRunningRoundAnswer,
} from "../../testing/round-fixtures";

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

beforeEach(() => {
  resetFakeQueue();
  window.sessionStorage.clear();
  showToast.mockReset();
  captureHandledError.mockReset();
  const detail = roundDetail();
  mockFetch({
    "/api/me": meFixture,
    // The server does not have the stop yet.
    "/api/me/running-round": { round: { ...detail.round, transectName: "Rondje Noord" } },
    "/api/map": appMapFixture,
    "/api/species": { species: speciesFixture },
    [`/api/rounds/${ROUND_ID}`]: detail,
  });
});

const user = () => userEvent.setup();
const stopOf = () =>
  fakeEnqueue.mock.calls
    .map(([item]) => item as FieldQueueItem)
    .find((item) => item.kind === "round.stop");

test("Bevestig queues the stop and leaves; with checks waiting Vanavond says so", async () => {
  setFakeQueue({ items: [queuedCheck(drain1), queuedCheck(drain2)], online: false });
  const { router, client } = renderRoutes([
    "/",
    `/round/${ROUND_ID}`,
    `/round/${ROUND_ID}/summary`,
  ]);
  expect(await screen.findByText("Nog niet gecontroleerd: 1")).toBeVisible();
  const visited: string[] = [];
  router.subscribe((state) => visited.push(state.location.pathname));

  const before = Date.now();
  await user().click(screen.getByRole("button", { name: "Bevestig" }));
  await waitFor(() => expect(router.state.location.pathname).toBe("/"));
  const stop = stopOf()!;
  expect(stop.request.path).toBe(stopRoundPath(ROUND_ID));
  expect(stop.subject).toMatchObject({ roundId: ROUND_ID, transectName: "Rondje Noord" });
  const endedAt = Date.parse((stop.request.body as { endedAt: string }).endedAt);
  expect(endedAt).toBeGreaterThanOrEqual(before - 1000);
  expect(endedAt).toBeLessThanOrEqual(Date.now());

  expect(await screen.findByText("Je bent offline.")).toBeVisible();
  expect(
    screen.getByText(
      "2 controles moeten nog verzonden worden. Open PadVinder als je weer verbinding hebt.",
    ),
  ).toBeVisible();
  expect(showToast).not.toHaveBeenCalled();
  // The stop waits in the queue: the running round, which the server still reports, stays shut.
  await waitForRunningRoundAnswer(client);
  expect(visited.filter((path) => path.startsWith("/round/"))).toEqual([]);
});

test("Bevestig with nothing waiting says the round stopped", async () => {
  const { router } = renderRoutes(["/", `/round/${ROUND_ID}`, `/round/${ROUND_ID}/summary`]);
  await user().click(await screen.findByRole("button", { name: "Bevestig" }));
  await waitFor(() => expect(router.state.location.pathname).toBe("/"));
  expect(showToast).toHaveBeenCalledWith("Je ronde is gestopt.");
  expect(screen.queryByText("Je bent offline.")).not.toBeInTheDocument();
});

test("Terug goes back to the round screen", async () => {
  const { router } = renderRoutes(["/", `/round/${ROUND_ID}`, `/round/${ROUND_ID}/summary`]);
  await user().click(await screen.findByRole("button", { name: "Terug" }));
  await waitFor(() => expect(router.state.location.pathname).toBe(`/round/${ROUND_ID}`));
  expect(fakeEnqueue).not.toHaveBeenCalled();
});

test("the unfolded list stays open after a change of a check and back", async () => {
  setFakeQueue({ items: [queuedCheck(drain1)] });
  const { router } = renderRoutes(["/", `/round/${ROUND_ID}`, `/round/${ROUND_ID}/summary`]);
  const u = user();
  await u.click(await screen.findByRole("button", { name: /^Bekijk alle controles/ }));
  await u.click(screen.getAllByRole("button", { name: /^Wijzig je controle/ })[0]!);
  await waitFor(() => expect(router.state.location.pathname).toMatch(/\/edit$/));
  await act(() => router.navigate(-1));
  expect(await screen.findByRole("button", { name: /^Bekijk alle controles/ })).toHaveAttribute(
    "aria-expanded",
    "true",
  );
});

test("opened by a link, Terug goes to the round, also after the list was unfolded", async () => {
  const { router } = renderRoutes([`/round/${ROUND_ID}/summary`]);
  const u = user();
  await u.click(await screen.findByRole("button", { name: /^Bekijk alle controles/ }));
  await u.click(screen.getByRole("button", { name: "Terug" }));
  await waitFor(() => expect(router.state.location.pathname).toBe(`/round/${ROUND_ID}`));
});

test("when the queue cannot store the stop, the summary stays with a message and the retry keeps endedAt", async () => {
  fakeEnqueue.mockRejectedValueOnce(new Error("IndexedDB failed"));
  const { router } = renderRoutes(["/", `/round/${ROUND_ID}`, `/round/${ROUND_ID}/summary`]);
  const u = user();
  await u.click(await screen.findByRole("button", { name: "Bevestig" }));

  expect(await screen.findByText("Je ronde is niet gestopt. Probeer het opnieuw.")).toBeVisible();
  expect(captureHandledError).toHaveBeenCalledWith(expect.any(Error));
  expect(router.state.location.pathname).toBe(`/round/${ROUND_ID}/summary`);
  const first = (fakeEnqueue.mock.calls[0]![0] as FieldQueueItem).request.body;

  // A minute later: the retry still sends the moment of the first tap.
  vi.useFakeTimers({ toFake: ["Date"], now: Date.now() + 60_000 });
  try {
    await u.click(screen.getByRole("button", { name: "Bevestig" }));
    await waitFor(() => expect(router.state.location.pathname).toBe("/"));
  } finally {
    vi.useRealTimers();
  }
  expect((fakeEnqueue.mock.calls[1]![0] as FieldQueueItem).request.body).toEqual(first);
});
