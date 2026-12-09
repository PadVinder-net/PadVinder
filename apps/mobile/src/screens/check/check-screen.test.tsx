import type { AppMapDrain } from "@padvinder/contracts";
import {
  appMapDrainsFixture,
  appMapOwnCheck,
  meFixture,
  speciesFixture,
} from "@padvinder/contracts/fixtures";
import { speciesPicture } from "@padvinder/ui";
import { createTestQueryClient, mockFetch } from "@padvinder/api-client/testing";
import { QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter, Outlet, RouterProvider } from "react-router";
import { afterEach, beforeEach, expect, test, vi, type Mock } from "vitest";
import type { FieldQueueItem } from "../../lib/field-queue/queue-item";
import type { DevicePosition, PositionState } from "../../hooks/use-position";
import type { CheckContext } from "../round/round-context";
import { CheckScreen } from "./check-screen";

const { enqueue, showToast, captureHandledError } = vi.hoisted(() => ({
  enqueue: vi.fn(),
  showToast: vi.fn(),
  captureHandledError: vi.fn(),
}));
vi.mock("../../lib/field-queue/field-queue-provider", () => ({
  useFieldQueue: () => ({ items: [], waiting: [], refused: [], online: true, enqueue }),
}));
vi.mock("@padvinder/ui", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@padvinder/ui")>()),
  showToast,
  captureHandledError,
}));

const [drain1, drain2, , drain4] = appMapDrainsFixture as [
  AppMapDrain,
  AppMapDrain,
  AppMapDrain,
  AppMapDrain,
];
const activeSpecies = speciesFixture.filter((species) => species.active);
const NOW = new Date("2027-03-12T20:30:00+01:00");

let state: PositionState;
let waitForFix: Mock<(ms: number) => Promise<DevicePosition | null>>;
let context: CheckContext;

function contextOf(roundId: string | null): CheckContext {
  return {
    roundId,
    organizationId: "org-1",
    home: "/",
    position: { latest: () => state, waitForFix },
    drain: (id) => appMapDrainsFixture.find((drain) => drain.id === id) ?? null,
    check: () => null,
    instructionsSeen: new Set(),
    markInstructionSeen(type) {
      this.instructionsSeen.add(type);
    },
  };
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
  state = { status: "off" };
  waitForFix = vi.fn(async () => null);
  context = contextOf(null);
  enqueue.mockReset();
  enqueue.mockResolvedValue(undefined);
  showToast.mockReset();
  captureHandledError.mockReset();
  mockFetch({
    "/api/me": meFixture,
    "/api/species": { species: speciesFixture },
    "/api/organizations/org-1/animal-suggestions": {
      suggestions: [{ kind: "other", otherName: "muis", uses: 3 }],
    },
    [`/api/drain-checks/${appMapOwnCheck.id}`]: appMapOwnCheck,
  });
});
afterEach(() => vi.useRealTimers());

function open(path: string) {
  const router = createMemoryRouter(
    [
      { path: "/", element: <p>Thuis</p> },
      {
        element: <Outlet context={context} />,
        children: [
          { path: "check/:drainId", element: <CheckScreen /> },
          { path: "checks/:checkId/edit", element: <CheckScreen /> },
        ],
      },
    ],
    { initialEntries: ["/", path], initialIndex: 1 },
  );
  const view = render(
    <QueryClientProvider client={createTestQueryClient()}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return { router, ...view };
}

const user = () => userEvent.setup();
const queued = (): FieldQueueItem => enqueue.mock.calls[0]![0] as FieldQueueItem;
const body = () => queued().request.body as Record<string, unknown>;

test("Leeg saves at once with a new ID, the tap's moment and the position", async () => {
  state = {
    status: "showing",
    position: { longitude: 5.1, latitude: 52.2, accuracyM: 8, at: NOW.getTime() - 4000 },
  };
  const { router } = open(`/check/${drain1.id}`);
  await user().click(await screen.findByRole("button", { name: /^Leeg/ }));
  await waitFor(() => expect(enqueue).toHaveBeenCalledTimes(1));
  expect(queued().kind).toBe("drainCheck.create");
  expect(body()).toMatchObject({
    id: expect.stringMatching(/^[0-9a-f-]{36}$/),
    drainId: drain1.id,
    roundId: null,
    observedAt: NOW.toISOString(),
    outcome: "empty",
    animals: [],
    location: { longitude: 5.1, latitude: 52.2, accuracyM: 8 },
  });
  expect(queued().subject).toMatchObject({
    drainId: drain1.id,
    municipalId: "VBS-001",
    outcome: "empty",
  });
  expect(showToast).toHaveBeenCalledWith("Controle van put VBS-001 is bewaard.");
  expect(router.state.location.pathname).toBe("/");
});

test("saves without a position when none comes in 5 seconds", async () => {
  state = { status: "waiting" };
  // The 5 seconds pass inside the wait; the check keeps the moment of the tap.
  waitForFix.mockImplementation(async () => {
    vi.setSystemTime(NOW.getTime() + 5000);
    return null;
  });
  open(`/check/${drain1.id}`);
  await user().click(await screen.findByRole("button", { name: /^Leeg/ }));
  await waitFor(() => expect(enqueue).toHaveBeenCalled());
  expect(waitForFix).toHaveBeenCalledWith(5000);
  expect(body().location).toBeNull();
  expect(body().observedAt).toBe(NOW.toISOString());
});

test("Dieren: Bewaar with nothing counted asks whether the drain was empty; Terug there stays", async () => {
  const u = user();
  open(`/check/${drain1.id}`);
  await u.click(await screen.findByRole("button", { name: /^Dieren/ }));
  await u.click(screen.getByRole("button", { name: "Bewaar" }));
  let dialog = await screen.findByRole("alertdialog", { name: "Geen dieren geteld" });
  expect(within(dialog).getByText("Je hebt geen dieren geteld. Was de put leeg?")).toBeVisible();
  await u.click(within(dialog).getByRole("button", { name: "Terug" }));
  await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
  expect(enqueue).not.toHaveBeenCalled();
  expect(screen.getByRole("group", { name: activeSpecies[0]!.dutchName })).toBeVisible();

  await u.type(screen.getByLabelText("Opmerking (optioneel)"), "droog");
  await u.click(screen.getByRole("button", { name: "Bewaar" }));
  dialog = await screen.findByRole("alertdialog", { name: "Geen dieren geteld" });
  await u.click(within(dialog).getByRole("button", { name: "Put was leeg" }));
  await waitFor(() => expect(enqueue).toHaveBeenCalled());
  expect(body()).toMatchObject({ outcome: "empty", animals: [], note: "droog" });
});

test("Dieren: Terug keeps the counts; Leeg after Terug drops them", async () => {
  const u = user();
  open(`/check/${drain1.id}`);
  await u.click(await screen.findByRole("button", { name: /^Dieren/ }));
  const name = activeSpecies[0]!.dutchName;
  await u.click(
    within(screen.getByRole("group", { name })).getByRole("button", { name: /\+1 levend/ }),
  );
  const counted = () =>
    within(screen.getByRole("group", { name })).queryByRole("button", {
      name: "Een levend minder",
    });
  expect(counted()).not.toBeNull();

  await u.click(screen.getByRole("button", { name: "Terug" }));
  expect(await screen.findByText("Wat vond je in de put?")).toBeInTheDocument();
  await u.click(screen.getByRole("button", { name: /^Dieren/ }));
  expect(counted()).not.toBeNull();

  await u.click(screen.getByRole("button", { name: "Terug" }));
  await u.click(screen.getByRole("button", { name: /^Niet gelukt/ }));
  await u.click(screen.getByRole("button", { name: "Terug" }));
  await u.click(screen.getByRole("button", { name: /^Dieren/ }));
  expect(counted()).toBeNull();

  await u.click(screen.getByRole("button", { name: "Terug" }));
  await u.click(screen.getByRole("button", { name: /^Leeg/ }));
  await waitFor(() => expect(enqueue).toHaveBeenCalled());
  expect(body().animals).toEqual([]);
});

test("Niet gelukt: Anders needs a text before Bewaar", async () => {
  const u = user();
  open(`/check/${drain1.id}`);
  await u.click(await screen.findByRole("button", { name: /^Niet gelukt/ }));
  const save = screen.getByRole("button", { name: "Bewaar" });
  expect(save).toBeDisabled();
  await u.click(screen.getByRole("radio", { name: "Anders" }));
  expect(save).toBeDisabled();
  await u.type(screen.getByLabelText("Wat ging er mis?"), "hond");
  expect(save).toBeEnabled();
  await u.type(screen.getByLabelText("Opmerking (optioneel)"), "later");
  await u.click(save);
  await waitFor(() => expect(enqueue).toHaveBeenCalled());
  expect(body()).toMatchObject({
    outcome: "failed",
    failureReason: "other",
    failureText: "hond",
    note: "later",
    animals: [],
  });
});

test("the back gesture on step 2 returns to step 1 with the counts", async () => {
  const u = user();
  const { router } = open(`/check/${drain1.id}`);
  await u.click(await screen.findByRole("button", { name: /^Dieren/ }));
  expect(router.state.location.search).toBe("?step=animals");
  const tile = screen.getByRole("group", { name: activeSpecies[0]!.dutchName });
  await u.click(within(tile).getByRole("button", { name: /\+1 dood/ }));
  await router.navigate(-1);
  expect(await screen.findByText("Wat vond je in de put?")).toBeInTheDocument();
  await u.click(screen.getByRole("button", { name: /^Dieren/ }));
  expect(screen.getByRole("button", { name: "Bewaar" })).toBeEnabled();
  // Saving from step 2 leaves the screen, not just the step.
  await u.click(screen.getByRole("button", { name: "Bewaar" }));
  await waitFor(() => expect(router.state.location.pathname).toBe("/"));
});

test("edit mode: title Put and its street, the current outcome marked, Leeg sends a change", async () => {
  const u = user();
  const check = {
    ...appMapOwnCheck,
    outcome: "failed" as const,
    failureReason: "traffic" as const,
  };
  mockFetch({
    "/api/me": meFixture,
    "/api/species": { species: speciesFixture },
    "/api/organizations/org-1/animal-suggestions": { suggestions: [] },
    [`/api/drain-checks/${check.id}`]: check,
  });
  const { router } = open(`/checks/${check.id}/edit`);
  expect(await screen.findByRole("heading", { name: "Put VBS-001" })).toBeInTheDocument();
  expect(screen.getByRole("button", { name: /^Niet gelukt/ })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await u.click(screen.getByRole("button", { name: /^Leeg/ }));
  await waitFor(() => expect(enqueue).toHaveBeenCalled());
  expect(queued().kind).toBe("drainCheck.change");
  expect(queued().request).toMatchObject({
    method: "PATCH",
    path: `/api/drain-checks/${check.id}`,
    body: { outcome: "empty", animals: [], failureReason: null, failureText: null },
  });
  expect(queued().subject).toMatchObject({ checkId: check.id, outcome: "empty" });
  expect(showToast).toHaveBeenCalledWith("Controle van put VBS-001 is gewijzigd.");
  expect(router.state.location.pathname).toBe("/");
});

test("Verwijder in the title bar asks, then queues a removal", async () => {
  const u = user();
  const { router } = open(`/checks/${appMapOwnCheck.id}/edit`);
  await u.click(await screen.findByRole("button", { name: "Verwijder" }));
  const dialog = await screen.findByRole("alertdialog");
  expect(within(dialog).getByText("Weet je zeker dat je deze controle verwijdert?")).toBeVisible();
  expect(enqueue).not.toHaveBeenCalled();
  await u.click(within(dialog).getByRole("button", { name: "Verwijder controle" }));
  await waitFor(() => expect(enqueue).toHaveBeenCalled());
  expect(queued().kind).toBe("drainCheck.remove");
  expect(queued().request).toMatchObject({
    method: "DELETE",
    path: `/api/drain-checks/${appMapOwnCheck.id}`,
  });
  expect(showToast).toHaveBeenCalledWith("Controle van put VBS-001 is verwijderd.");
  expect(router.state.location.pathname).toBe("/");
});

test("the instruction shows once per type per round, never for a type without one", async () => {
  context = contextOf("round-1");
  const u = user();
  const first = open(`/check/${drain1.id}`);
  expect(await screen.findByText("Zo open je deze put")).toBeInTheDocument();
  expect(screen.getByText("Type: kolk 300x500")).toBeInTheDocument();
  await u.click(screen.getByRole("button", { name: "Verder" }));
  expect(await screen.findByText("Wat vond je in de put?")).toBeInTheDocument();
  first.unmount();

  const second = open(`/check/${drain2.id}`);
  expect(await screen.findByText("Wat vond je in de put?")).toBeInTheDocument();
  expect(screen.queryByText("Zo open je deze put")).toBeNull();
  second.unmount();

  open(`/check/${drain4.id}`);
  expect(await screen.findByText("Wat vond je in de put?")).toBeInTheDocument();
  expect(screen.queryByText("Zo open je deze put")).toBeNull();
});

test("a check on its own never shows the instruction", async () => {
  open(`/check/${drain1.id}`);
  expect(await screen.findByText("Wat vond je in de put?")).toBeInTheDocument();
  expect(screen.queryByText("Zo open je deze put")).toBeNull();
});

test("an other animal added from the sheet becomes a tile with the general picture", async () => {
  const u = user();
  open(`/check/${drain1.id}`);
  await u.click(await screen.findByRole("button", { name: /^Dieren/ }));
  await u.click(screen.getByRole("button", { name: "Ander dier…" }));
  await u.type(await screen.findByLabelText("Zoek een dier"), "wezel");
  await u.click(await screen.findByRole("button", { name: "'wezel' toevoegen als ander dier" }));
  const tile = await screen.findByRole("group", { name: "wezel" });
  expect(tile.querySelector("img")).toHaveAttribute("src", speciesPicture(null));
  // The sheet also offers Onbekend and the organization's other names.
  await u.click(screen.getByRole("button", { name: "Ander dier…" }));
  expect(await screen.findByRole("button", { name: "Voeg Onbekend toe" })).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Voeg Muis toe" })).toBeInTheDocument();
});

test("a species without a tile comes from the sheet as a tile of that species", async () => {
  const u = user();
  const kamsalamander = speciesFixture.find((species) => species.dutchName === "kamsalamander")!;
  open(`/check/${drain1.id}`);
  await u.click(await screen.findByRole("button", { name: /^Dieren/ }));
  expect(screen.queryByRole("group", { name: "kamsalamander" })).toBeNull();
  await u.click(screen.getByRole("button", { name: "Ander dier…" }));
  await u.click(await screen.findByRole("button", { name: "Voeg Kamsalamander toe" }));
  const tile = await screen.findByRole("group", { name: "kamsalamander" });
  expect(tile.querySelector("img")).toHaveAttribute("src", speciesPicture(kamsalamander.id));
  await u.click(within(tile).getByRole("button", { name: /\+1 levend/ }));
  await u.click(screen.getByRole("button", { name: "Ander dier…" }));
  expect(
    await screen.findByRole("button", { name: "Voeg Kleine watersalamander toe" }),
  ).toBeVisible();
  expect(screen.queryByRole("button", { name: "Voeg Kamsalamander toe" })).toBeNull();
  await u.click(screen.getByRole("button", { name: "Voeg Onbekend toe" }));
  await u.click(screen.getByRole("button", { name: "Bewaar" }));
  await waitFor(() => expect(enqueue).toHaveBeenCalled());
  expect(body().animals).toEqual([
    { kind: "species", speciesId: kamsalamander.id, condition: "alive", count: 1 },
  ]);
});

test("the sheet does not offer an official species as an other animal", async () => {
  const u = user();
  open(`/check/${drain1.id}`);
  await u.click(await screen.findByRole("button", { name: /^Dieren/ }));
  await u.click(screen.getByRole("button", { name: "Ander dier…" }));
  await u.type(await screen.findByLabelText("Zoek een dier"), activeSpecies[0]!.dutchName);
  expect(screen.queryByText(/toevoegen als ander dier/)).toBeNull();
});

test("a failed enqueue keeps the screen and says so", async () => {
  enqueue.mockRejectedValue(new Error("IndexedDB"));
  const { router } = open(`/check/${drain1.id}`);
  await user().click(await screen.findByRole("button", { name: /^Leeg/ }));
  await waitFor(() =>
    expect(showToast).toHaveBeenCalledWith("Je controle is niet bewaard. Probeer het opnieuw."),
  );
  expect(showToast).not.toHaveBeenCalledWith("Controle van put VBS-001 is bewaard.");
  expect(captureHandledError).toHaveBeenCalledTimes(1);
  expect(router.state.location.pathname).toBe(`/check/${drain1.id}`);
  expect(screen.getByRole("button", { name: /^Leeg/ })).toBeEnabled();

  // The second tap is the same check: same ID, same moment.
  enqueue.mockResolvedValue(undefined);
  vi.setSystemTime(NOW.getTime() + 60_000);
  await user().click(screen.getByRole("button", { name: /^Leeg/ }));
  await waitFor(() => expect(enqueue).toHaveBeenCalledTimes(2));
  const [first, second] = enqueue.mock.calls.map(
    (call) => (call[0] as FieldQueueItem).request.body as { id: string; observedAt: string },
  );
  expect(second!.id).toBe(first!.id);
  expect(second!.observedAt).toBe(first!.observedAt);
});

test("Annuleer leaves the screen without saving", async () => {
  const { router } = open(`/check/${drain1.id}`);
  await user().click(await screen.findByRole("button", { name: "Annuleer" }));
  expect(router.state.location.pathname).toBe("/");
  expect(enqueue).not.toHaveBeenCalled();
});

test("leaving while the position is awaited saves nothing and leaves once", async () => {
  state = { status: "waiting" };
  let fix!: (value: null) => void;
  waitForFix.mockReturnValue(new Promise((resolve) => (fix = resolve)));
  const { router } = open(`/check/${drain1.id}`);
  await user().click(await screen.findByRole("button", { name: /^Leeg/ }));
  expect(screen.getByRole("button", { name: "Annuleer" })).toBeDisabled();
  expect(screen.getByRole("status", { name: "Bezig met bewaren" })).toBeInTheDocument();
  await router.navigate(-1);
  expect(await screen.findByText("Thuis")).toBeInTheDocument();
  fix(null);
  await new Promise((resolve) => setTimeout(resolve, 20));
  expect(enqueue).not.toHaveBeenCalled();
  expect(showToast.mock.calls).toEqual([]);
  expect(router.state.location.pathname).toBe("/");
});

test("a screen that is the first history entry goes home after saving", async () => {
  const router = createMemoryRouter(
    [
      { path: "/", element: <p>Thuis</p> },
      {
        element: <Outlet context={context} />,
        children: [{ path: "check/:drainId", element: <CheckScreen /> }],
      },
    ],
    { initialEntries: [`/check/${drain1.id}`] },
  );
  render(
    <QueryClientProvider client={createTestQueryClient()}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  const u = user();
  await u.click(await screen.findByRole("button", { name: /^Dieren/ }));
  const tile = screen.getByRole("group", { name: activeSpecies[0]!.dutchName });
  await u.click(within(tile).getByRole("button", { name: /\+1 levend/ }));
  await u.click(screen.getByRole("button", { name: "Bewaar" }));
  await waitFor(() => expect(router.state.location.pathname).toBe("/"));
  expect(await screen.findByText("Thuis")).toBeInTheDocument();
});

test("edit mode past mayChangeUntil says so and leaves through Terug", async () => {
  const old = { ...appMapOwnCheck, mayChangeUntil: "2027-03-12T20:00:00+01:00" };
  mockFetch({
    "/api/me": meFixture,
    "/api/species": { species: speciesFixture },
    "/api/organizations/org-1/animal-suggestions": { suggestions: [] },
    [`/api/drain-checks/${old.id}`]: old,
  });
  const { router } = open(`/checks/${old.id}/edit`);
  expect(await screen.findByText("Je kunt deze controle niet meer wijzigen.")).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: /^Leeg/ })).toBeNull();
  await user().click(screen.getByRole("button", { name: "Terug" }));
  expect(router.state.location.pathname).toBe("/");
});

test("a check that fails to load says it cannot load, only a 404 says not found", async () => {
  mockFetch({
    "/api/me": meFixture,
    "/api/species": { species: speciesFixture },
    "/api/organizations/org-1/animal-suggestions": { suggestions: [] },
    [`/api/drain-checks/${appMapOwnCheck.id}`]: () =>
      Response.json(
        { statusCode: 500, error: "Error", message: "x", code: "internal" },
        { status: 500 },
      ),
  });
  open(`/checks/${appMapOwnCheck.id}/edit`);
  // The query tries three more times, a second apart and more, before it gives up.
  expect(await screen.findByText(/kan nu niet laden/, {}, { timeout: 12_000 })).toBeInTheDocument();
  expect(screen.queryByText("Deze controle is niet gevonden.")).toBeNull();
}, 15_000);

test("a check the server does not know is not found", async () => {
  mockFetch({
    "/api/me": meFixture,
    "/api/species": { species: speciesFixture },
    "/api/organizations/org-1/animal-suggestions": { suggestions: [] },
    [`/api/drain-checks/${appMapOwnCheck.id}`]: () =>
      Response.json(
        { statusCode: 404, error: "Not Found", message: "x", code: "not_found" },
        { status: 404 },
      ),
  });
  open(`/checks/${appMapOwnCheck.id}/edit`);
  expect(await screen.findByText("Deze controle is niet gevonden.")).toBeInTheDocument();
});
