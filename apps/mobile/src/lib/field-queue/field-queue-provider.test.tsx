import type { CreateDrainCheckRequest } from "@padvinder/contracts";
import { createTestQueryClient, mockFetch } from "@padvinder/api-client/testing";
import { QueryClientProvider } from "@tanstack/react-query";
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterEach, expect, test } from "vitest";
import { RootLayout } from "../../components/root-layout";
import { FieldQueueProvider, useFieldQueue } from "./field-queue-provider";
import { createCheckItem, removeCheckItem } from "./field-writes";
import { openFieldQueueStore } from "./queue-store";

const safetyTestRequired = () =>
  Response.json(
    { statusCode: 403, error: "Forbidden", message: "x", code: "safety_test_required" },
    { status: 403 },
  );

afterEach(() => {
  window.dispatchEvent(new Event("online"));
});

let queue: ReturnType<typeof useFieldQueue>;

function Probe() {
  queue = useFieldQueue();
  return null;
}

function renderQueue(accountId: string) {
  const router = createMemoryRouter([
    { element: <RootLayout />, children: [{ index: true, element: <Probe /> }] },
  ]);
  render(
    <QueryClientProvider client={createTestQueryClient()}>
      <FieldQueueProvider accountId={accountId}>
        <RouterProvider router={router} />
      </FieldQueueProvider>
    </QueryClientProvider>,
  );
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
