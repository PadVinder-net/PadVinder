import {
  appMapDrainsFixture,
  appMapFixture,
  meFixture,
  speciesFixture,
} from "@padvinder/contracts/fixtures";
import type { RoundDetail } from "@padvinder/contracts";
import { getRoundQueryKey } from "@padvinder/api-client";
import { mockFetch } from "@padvinder/api-client/testing";
import { formatTime } from "@padvinder/ui";
import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, test, vi } from "vitest";
import type { FieldQueueItem } from "../../lib/field-queue/queue-item";
import { fakeEnqueue, resetFakeQueue, setFakeQueue } from "../../testing/fake-field-queue";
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

beforeEach(() => {
  resetFakeQueue();
  showToast.mockReset();
  captureHandledError.mockReset();
  window.sessionStorage.clear();
});

const user = () => userEvent.setup();
const rowOf = (municipalId: string) =>
  screen.getByText(`Put ${municipalId}`, { selector: "p" }).closest("li")!;

test("shows n van m and the next drain; Controleer opens the check of this round", async () => {
  const detail = roundDetail();
  setFakeQueue({ items: [queuedCheck(drain1)] });
  answerRound(detail);
  const { router } = renderRoutes(["/", `/round/${ROUND_ID}`]);

  expect(
    await screen.findByText(`Ronde sinds ${formatTime(detail.round.startedAt)} · 1 van 3`),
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

test("an extra drain from the map sheet is checked in this round", async () => {
  answerRound(roundDetail());
  const { router } = renderRoutes(["/", `/round/${ROUND_ID}`]);
  const u = user();

  await u.click(await screen.findByRole("button", { name: `Put ${drain5.id}` }));
  const sheet = await screen.findByRole("region", { name: `Put ${drain5.municipalId}` });
  await u.click(within(sheet).getByRole("button", { name: "Controleer" }));
  expect(router.state.location.pathname).toBe(`/round/${ROUND_ID}/check/${drain5.id}`);

  await u.click(await screen.findByRole("button", { name: /^Leeg/ }));
  await waitFor(() => expect(fakeEnqueue).toHaveBeenCalledTimes(1));
  const item = fakeEnqueue.mock.calls[0]![0] as FieldQueueItem;
  expect(item.request.body).toMatchObject({ drainId: drain5.id, roundId: ROUND_ID });
  expect(item.subject).toMatchObject({ roundId: ROUND_ID, municipalId: drain5.municipalId });
  await waitFor(() => expect(router.state.location.pathname).toBe(`/round/${ROUND_ID}`));
  // The extra drain is at the end of the list, with its result.
  const rows = screen.getAllByRole("listitem");
  expect(rows.at(-1)).toHaveTextContent(`Put ${drain5.municipalId}`);
  expect(rows.at(-1)).toHaveTextContent("Leeg");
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
  expect(await screen.findByText(/· 1 van 3$/)).toBeVisible();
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
  expect(screen.getByText(/· 1 van 3$/)).toBeVisible();
  expect(rowOf(drain1.municipalId)).toHaveTextContent("Leeg");
  await waitFor(() =>
    expect(calls.filter((path) => path === `/api/rounds/${ROUND_ID}`).length).toBeGreaterThan(
      fetchesBefore,
    ),
  );

  await act(async () => release());
  expect(screen.getByText(/· 1 van 3$/)).toBeVisible();
  expect(rowOf(drain1.municipalId)).toHaveTextContent("Leeg");
});

test("a sent check stays on the list when the round's refetch fails, until an answer shows it", async () => {
  const item = queuedCheck(drain1);
  const body = item.request.body as { id: string; observedAt: string };
  setFakeQueue({ items: [item] });
  let answer: () => unknown = () => roundDetail();
  answerRound(() => answer());
  const { client } = renderRoutes(["/", `/round/${ROUND_ID}`]);
  expect(await screen.findByText(/· 1 van 3$/)).toBeVisible();
  const roundState = () => client.getQueryState(getRoundQueryKey({ path: { roundId: ROUND_ID } }));

  // An answer the round query does not retry, so the refetch fails at once.
  answer = () => errorResponse(403, "not_allowed");
  act(() => setFakeQueue({ items: [] }));
  await waitFor(() => expect(roundState()?.status).toBe("error"));
  expect(screen.getByText(/· 1 van 3$/)).toBeVisible();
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
  expect(screen.getByText(/· 1 van 3$/)).toBeVisible();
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
