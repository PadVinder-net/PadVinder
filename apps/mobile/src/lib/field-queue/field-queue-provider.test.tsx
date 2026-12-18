import type { CreateDrainCheckRequest } from "@padvinder/contracts";
import { useMe } from "@padvinder/api-client";
import { createTestQueryClient, mockFetch } from "@padvinder/api-client/testing";
import { QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterEach, expect, test, vi } from "vitest";
import { RootLayout } from "../../components/root-layout";
import { reportServerAnswer } from "../../hooks/use-maintenance";
import { FieldQueueProvider, useFieldQueue } from "./field-queue-provider";
import { createCheckItem, removeCheckItem, stopRoundItem } from "./field-writes";
import { KEEP_SENT_DAYS, type SentCopy } from "./queue-item";
import { openFieldQueueStore, type FieldQueueStore } from "./queue-store";

const { captureHandledError, storeFault } = vi.hoisted(() => ({
  captureHandledError: vi.fn(),
  storeFault: { open: null as Error | null, list: null as Error | null },
}));

vi.mock("@padvinder/ui", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@padvinder/ui")>()),
  captureHandledError,
}));

// The real store, unless a test makes opening it or listing its items fail.
vi.mock("./queue-store", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./queue-store")>();
  return {
    ...actual,
    async openFieldQueueStore(): Promise<FieldQueueStore> {
      if (storeFault.open) throw storeFault.open;
      const store = await actual.openFieldQueueStore();
      return {
        ...store,
        list: (accountId) =>
          storeFault.list ? Promise.reject(storeFault.list) : store.list(accountId),
      };
    },
  };
});

const safetyTestRequired = () =>
  Response.json(
    { statusCode: 403, error: "Forbidden", message: "x", code: "safety_test_required" },
    { status: 403 },
  );

afterEach(() => {
  reportServerAnswer(200, null);
  window.dispatchEvent(new Event("online"));
  captureHandledError.mockReset();
  storeFault.open = null;
  storeFault.list = null;
});

let queue: ReturnType<typeof useFieldQueue>;

function Probe() {
  queue = useFieldQueue();
  return null;
}

/** Watches me, as `AuthGate` does, so a refetch of me sends a request. */
function MeProbe() {
  useMe();
  return null;
}

type DataRestore = { id: string; backupTakenAt: string } | null;

function renderQueue(
  accountId: string,
  { watchMe = false, dataRestore = null as DataRestore } = {},
) {
  const router = createMemoryRouter([
    {
      element: <RootLayout />,
      children: [
        {
          index: true,
          element: (
            <>
              <Probe />
              {watchMe ? <MeProbe /> : null}
            </>
          ),
        },
      ],
    },
  ]);
  const queryClient = createTestQueryClient();
  const tree = (restore: DataRestore) => (
    <QueryClientProvider client={queryClient}>
      <FieldQueueProvider accountId={accountId} dataRestore={restore}>
        <RouterProvider router={router} />
      </FieldQueueProvider>
    </QueryClientProvider>
  );
  const { rerender } = render(tree(dataRestore));
  return { restoreAgain: (restore: DataRestore) => rerender(tree(restore)) };
}

function checkItem(accountId: string) {
  const body = {
    id: "019587a0-0000-7000-8000-000000000001",
    drainId: "5b0f6f7e-0000-4000-8000-000000000001",
    roundId: null,
    observedAt: "2027-03-01T20:05:00.000Z",
    location: null,
    outcome: "empty",
    animals: [],
    otherAnimals: [],
    failureReason: null,
    failureText: null,
    note: null,
  } as unknown as CreateDrainCheckRequest;
  return createCheckItem(accountId, body, {
    drainId: body.drainId,
    municipalId: "0412",
    outcome: "empty",
  });
}

test("a check queued without a connection shows Offline, and is sent when it is back", async () => {
  mockFetch({});
  renderQueue("account-offline");
  await act(() => queue.enqueue(checkItem("account-offline")));
  await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("Offline"));
  expect(screen.getByRole("status")).toHaveTextContent("1 controle nog te versturen");
  expect(queue.online).toBe(false);
  expect(queue.waiting).toHaveLength(1);

  mockFetch({ "POST /api/drain-checks": Response.json({}, { status: 201 }) });
  act(() => window.dispatchEvent(new Event("online")));
  await waitFor(() => expect(screen.queryByRole("status")).toBeNull());
  expect(queue.items).toEqual([]);
});

test("a send answered with maintenance shows Onderhoud, and the next answer clears it", async () => {
  mockFetch({
    "POST /api/drain-checks": Response.json(
      {
        statusCode: 503,
        error: "Service Unavailable",
        message: "PadVinder is in maintenance.",
        code: "maintenance",
      },
      { status: 503 },
    ),
  });
  renderQueue("account-maintenance");
  await act(() => queue.enqueue(checkItem("account-maintenance")));
  await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("Onderhoud"));
  expect(screen.getByRole("status")).toHaveTextContent("1 controle nog te versturen");

  mockFetch({ "POST /api/drain-checks": Response.json({}, { status: 201 }) });
  act(() => window.dispatchEvent(new Event("online")));
  await waitFor(() => expect(screen.queryByRole("status")).toBeNull());
});

test("a refused check is listed with its reason and removed after the question", async () => {
  mockFetch({ "POST /api/drain-checks": safetyTestRequired() });
  renderQueue("account-refused");
  await act(() => queue.enqueue(checkItem("account-refused")));
  await userEvent.click(await screen.findByRole("button", { name: "1 controle is niet bewaard" }));

  const sheet = screen.getByRole("dialog", { name: "Niet bewaard" });
  expect(within(sheet).getByText("Put 0412 · 21:05 · Leeg")).toBeVisible();
  expect(within(sheet).getByText("Je veiligheidstoets is niet meer geldig.")).toBeVisible();
  await userEvent.click(within(sheet).getByRole("button", { name: "Verwijder" }));
  const question = screen.getByRole("alertdialog");
  expect(question).toHaveTextContent("Weet je zeker dat je deze controle verwijdert?");
  await userEvent.click(within(question).getByRole("button", { name: "Verwijder" }));

  // While the sheet is open, the bar is hidden from the accessibility tree: wait for the sheet.
  await waitFor(() => expect(screen.queryByRole("dialog", { name: "Niet bewaard" })).toBeNull());
  expect(screen.queryByRole("status")).toBeNull();
  const store = await openFieldQueueStore();
  try {
    expect(await store.list("account-refused")).toEqual([]);
  } finally {
    store.close();
  }
});

test("after the last refused item is removed, a new refusal waits for a tap on the bar", async () => {
  mockFetch({ "POST /api/drain-checks": safetyTestRequired() });
  renderQueue("account-again");
  await act(() => queue.enqueue(checkItem("account-again")));
  await userEvent.click(await screen.findByRole("button", { name: "1 controle is niet bewaard" }));
  await userEvent.click(
    within(screen.getByRole("dialog", { name: "Niet bewaard" })).getByRole("button", {
      name: "Verwijder",
    }),
  );
  await userEvent.click(
    within(screen.getByRole("alertdialog")).getByRole("button", { name: "Verwijder" }),
  );
  await waitFor(() => expect(screen.queryByRole("dialog", { name: "Niet bewaard" })).toBeNull());

  await act(() => queue.enqueue(checkItem("account-again")));
  await screen.findByRole("button", { name: "1 controle is niet bewaard" });
  expect(screen.queryByRole("dialog")).toBeNull();
  await userEvent.click(screen.getByRole("button", { name: "1 controle is niet bewaard" }));
  expect(screen.getByRole("dialog", { name: "Niet bewaard" })).toBeVisible();
});

test("another account's items are neither shown nor sent", async () => {
  const store = await openFieldQueueStore();
  const other = removeCheckItem("account-b", "019587a0-0000-7000-8000-0000000000bb", {
    municipalId: "0999",
  });
  try {
    await store.put(other);
    const { calls } = mockFetch({ "POST /api/drain-checks": safetyTestRequired() });
    renderQueue("account-a");
    expect(screen.queryByRole("status")).toBeNull();
    // A refusal of A's own item shows that the queue ran for A without touching B's item.
    await act(() => queue.enqueue(checkItem("account-a")));
    await screen.findByRole("button", { name: "1 controle is niet bewaard" });
    expect(queue.items.map((item) => item.accountId)).toEqual(["account-a"]);
    expect(calls).toEqual(["/api/drain-checks"]);
    expect(await store.get(other.id)).toEqual(other);
  } finally {
    store.close();
  }
});

test("a 401 asks who is logged in again and keeps the item waiting", async () => {
  const { calls } = mockFetch({
    "/api/me": { id: "account-401" },
    "POST /api/drain-checks": Response.json(
      { statusCode: 401, error: "Unauthorized", message: "x", code: "not_logged_in" },
      { status: 401 },
    ),
  });
  renderQueue("account-401", { watchMe: true });
  await waitFor(() => expect(calls.filter((path) => path === "/api/me")).toHaveLength(1));

  await act(() => queue.enqueue(checkItem("account-401")));

  await waitFor(() => expect(calls.filter((path) => path === "/api/me")).toHaveLength(2));
  expect(queue.waiting).toHaveLength(1);
  expect(queue.refused).toEqual([]);
});

test("enqueue rejects an item of another account and stores nothing", async () => {
  renderQueue("account-own");

  await expect(queue.enqueue(checkItem("account-someone-else"))).rejects.toThrow("another account");

  const store = await openFieldQueueStore();
  try {
    expect(await store.list("account-someone-else")).toEqual([]);
  } finally {
    store.close();
  }
});

test("a failing queue is reported with the error only", async () => {
  const fault = new Error("list failed");
  storeFault.list = fault;
  renderQueue("account-fault");

  await waitFor(() => expect(captureHandledError).toHaveBeenCalledWith(fault));
  for (const call of captureHandledError.mock.calls) expect(call).toEqual([fault]);
});

test("a store that cannot be opened is reported, and enqueue rejects to its caller", async () => {
  const fault = new Error("open failed");
  storeFault.open = fault;
  renderQueue("account-no-store");

  await waitFor(() => expect(captureHandledError).toHaveBeenCalledWith(fault));
  await expect(queue.enqueue(checkItem("account-no-store"))).rejects.toBe(fault);
});

test("coming to the front shows what another tab changed in the queue", async () => {
  renderQueue("account-tabs");
  await act(async () => {});

  // Another tab got a refusal: nothing in this tab sends or changes anything.
  const store = await openFieldQueueStore();
  try {
    await store.put({
      ...checkItem("account-tabs"),
      state: "refused",
      refusal: { status: 403, code: "safety_test_required" },
    });
  } finally {
    store.close();
  }
  act(() => document.dispatchEvent(new Event("visibilitychange")));

  await screen.findByRole("button", { name: "1 controle is niet bewaard" });
});

test("loaded turns true once the store's items were listed, also when the store failed", async () => {
  renderQueue("account-loaded");
  expect(queue.loaded).toBe(false);
  await waitFor(() => expect(queue.loaded).toBe(true));
  cleanup();

  storeFault.open = new Error("open failed");
  renderQueue("account-loaded-no-store");
  expect(queue.loaded).toBe(false);
  await waitFor(() => expect(queue.loaded).toBe(true));
});

const hoursAgo = (hours: number) => new Date(Date.now() - hours * 3_600_000).toISOString();

function keptCheck(accountId: string, n: number, answeredAt = hoursAgo(1)): SentCopy {
  const item = checkItem(accountId);
  const id = `019587a0-0000-7000-8000-00000000010${n}`;
  return {
    id,
    format: 1,
    accountId,
    kind: item.kind,
    request: { ...item.request, body: { ...(item.request.body as object), id } },
    queuedAt: answeredAt,
    answeredAt,
  };
}

async function withStore<T>(use: (store: FieldQueueStore) => Promise<T>): Promise<T> {
  const store = await openFieldQueueStore();
  try {
    return await use(store);
  } finally {
    store.close();
  }
}

const restoreOne = { id: "restore-1", backupTakenAt: hoursAgo(48) };
const restoreTwo = { id: "restore-2", backupTakenAt: hoursAgo(2) };
const noRound = { round: null };

test("a restore the phone has not seen is stored, and nothing is sent again", async () => {
  await withStore((store) => store.keep(keptCheck("account-first-sight", 1)));
  const { calls } = mockFetch({
    "/api/me/running-round": noRound,
    "POST /api/drain-checks": Response.json({}, { status: 201 }),
  });
  renderQueue("account-first-sight", { dataRestore: restoreTwo });

  await waitFor(async () =>
    expect(await withStore((store) => store.getMarker("account-first-sight"))).toEqual({
      accountId: "account-first-sight",
      dataRestoreId: "restore-2",
    }),
  );
  expect(calls).not.toContain("/api/drain-checks");
  expect(queue.replay).toBeNull();
});

test("a new restore sends the kept copies again once, while the bar counts them", async () => {
  const account = "account-replay";
  await withStore(async (store) => {
    await store.putMarker({ accountId: account, dataRestoreId: "restore-1" });
    await store.keep(keptCheck(account, 1));
    await store.keep(keptCheck(account, 2));
  });
  let answer = () => {};
  const answered = new Promise<void>((resolve) => (answer = resolve));
  const sentIds: string[] = [];
  const { calls } = mockFetch({
    "/api/me/running-round": noRound,
    "POST /api/drain-checks": async (request: Request) => {
      sentIds.push(((await request.json()) as { id: string }).id);
      await answered;
      return Response.json({}, { status: 201 });
    },
  });
  const { restoreAgain } = renderQueue(account, { dataRestore: restoreOne });
  await waitFor(() => expect(queue.loaded).toBe(true));
  await act(async () => {});
  expect(calls).toEqual([]);

  restoreAgain(restoreTwo);

  await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("Versturen…"));
  expect(screen.getByRole("status")).toHaveTextContent("2 controles opnieuw versturen");
  expect(queue.replay).toEqual({ checksLeft: 2 });
  answer();
  await waitFor(() => expect(queue.replay).toBeNull());
  expect(screen.queryByRole("status")).toBeNull();
  expect(sentIds).toEqual([
    "019587a0-0000-7000-8000-000000000101",
    "019587a0-0000-7000-8000-000000000102",
  ]);
  expect(await withStore((store) => store.getMarker(account))).toEqual({
    accountId: account,
    dataRestoreId: "restore-2",
  });
});

test("copies older than the kept days are removed on mount", async () => {
  const account = "account-prune";
  const old = keptCheck(account, 1, hoursAgo(KEEP_SENT_DAYS * 24 + 1));
  const recent = keptCheck(account, 2, hoursAgo(KEEP_SENT_DAYS * 24 - 1));
  await withStore(async (store) => {
    await store.keep(old);
    await store.keep(recent);
  });
  mockFetch({ "/api/me/running-round": noRound });
  renderQueue(account);

  await waitFor(async () =>
    expect(await withStore((store) => store.listSent(account))).toEqual([recent]),
  );
});

test("with a round running, the replay waits until the round's stop was sent", async () => {
  const account = "account-round";
  const roundId = "019587a0-0000-7000-8000-0000000000ff";
  await withStore(async (store) => {
    await store.putMarker({ accountId: account, dataRestoreId: "restore-1" });
    await store.keep(keptCheck(account, 1));
  });
  let running = true;
  const { calls } = mockFetch({
    "/api/me/running-round": () =>
      running
        ? {
            round: {
              id: roundId,
              endedAt: null,
              startedAt: hoursAgo(1),
              transectName: "Lange Laan",
            },
          }
        : noRound,
    [`POST /api/rounds/${roundId}/stop`]: () => {
      running = false;
      return Response.json({});
    },
    "POST /api/drain-checks": Response.json({}, { status: 201 }),
  });
  renderQueue(account, { dataRestore: restoreTwo });
  await waitFor(() => expect(calls).toContain("/api/me/running-round"));
  await act(async () => {});
  expect(calls).not.toContain("/api/drain-checks");

  await act(() =>
    queue.enqueue(
      stopRoundItem(account, roundId, { endedAt: hoursAgo(0) }, { transectName: "Lange Laan" }),
    ),
  );

  await waitFor(() => expect(calls).toContain("/api/drain-checks"));
  expect(calls.filter((path) => path === "/api/drain-checks")).toHaveLength(1);
  await waitFor(async () =>
    expect((await withStore((store) => store.getMarker(account)))?.dataRestoreId).toBe("restore-2"),
  );
});

test("a trigger during a replay run makes one more run after it ends", async () => {
  const account = "account-rerun";
  await withStore(async (store) => {
    await store.putMarker({ accountId: account, dataRestoreId: "restore-1" });
    await store.keep(keptCheck(account, 1));
  });
  let answerFirst = () => {};
  const firstAnswered = new Promise<void>((resolve) => (answerFirst = resolve));
  let asked = 0;
  const running = {
    round: {
      id: "019587a0-0000-7000-8000-0000000000fe",
      endedAt: null,
      startedAt: hoursAgo(1),
      transectName: "Lange Laan",
    },
  };
  const { calls } = mockFetch({
    "/api/me/running-round": async () => {
      asked += 1;
      if (asked > 1) return Response.json(noRound);
      await firstAnswered;
      return Response.json(running);
    },
    "POST /api/drain-checks": Response.json({}, { status: 201 }),
  });
  renderQueue(account, { dataRestore: restoreTwo });
  await waitFor(() => expect(asked).toBe(1));

  // The round ended while the first run still asked about it: that run waits, the next replays.
  act(() => document.dispatchEvent(new Event("visibilitychange")));
  answerFirst();

  await waitFor(() => expect(calls).toContain("/api/drain-checks"));
  await waitFor(async () =>
    expect((await withStore((store) => store.getMarker(account)))?.dataRestoreId).toBe("restore-2"),
  );
});
