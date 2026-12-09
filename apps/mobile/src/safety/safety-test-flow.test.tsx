import { getMeQueryKey } from "@padvinder/api-client";
import { createTestQueryClient, mockFetch } from "@padvinder/api-client/testing";
import { SAFETY_TEST, seasonOf, type MeResponse } from "@padvinder/contracts";
import { meFixture } from "@padvinder/contracts/fixtures";
import { QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, test, vi } from "vitest";
import { FieldQueueProvider } from "../lib/field-queue/field-queue-provider";
import { openFieldQueueStore, type FieldQueueStore } from "../lib/field-queue/queue-store";
import { SafetyGateProvider, useSafetyGate } from "./safety-gate";

const { captureHandledError, storeFault } = vi.hoisted(() => ({
  captureHandledError: vi.fn(),
  storeFault: { keep: null as Error | null },
}));

vi.mock("@padvinder/ui", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@padvinder/ui")>()),
  captureHandledError,
}));

vi.mock("../lib/field-queue/queue-store", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../lib/field-queue/queue-store")>();
  return {
    ...actual,
    async openFieldQueueStore(): Promise<FieldQueueStore> {
      const store = await actual.openFieldQueueStore();
      return {
        ...store,
        keep: (copy) => (storeFault.keep ? Promise.reject(storeFault.keep) : store.keep(copy)),
      };
    },
  };
});

const now = new Date();
const accountId = meFixture.user.id;
const cleared: MeResponse = {
  ...meFixture,
  safetyClearance: { season: seasonOf(now), passedAt: now.toISOString() },
};
const clearance = {
  id: "0192f3c0-0000-7000-8000-000000000009",
  season: seasonOf(now),
  testVersion: SAFETY_TEST.version,
  passedAt: now.toISOString(),
};
const answeredHeader = "Tue, 08 Dec 2026 10:00:00 GMT";

afterEach(async () => {
  captureHandledError.mockReset();
  storeFault.keep = null;
  const store = await openFieldQueueStore();
  await store.pruneSent(accountId, new Date("2100-01-01"));
  store.close();
  vi.restoreAllMocks();
});

function Probe({ next }: { next(): void }) {
  const gate = useSafetyGate();
  return (
    <button type="button" onClick={() => gate.requireClearance(next)}>
      Controleer
    </button>
  );
}

function mockServer(answers: (() => Response)[]) {
  const sent: { id: string; passedAt: string }[] = [];
  mockFetch({
    "/api/me": () => cleared,
    "POST /api/safety-clearances": async (request: Request) => {
      sent.push(await request.json());
      return answers.shift()!();
    },
  });
  return sent;
}

const created = () => Response.json(clearance, { status: 201, headers: { date: answeredHeader } });
const refused = () =>
  Response.json(
    { statusCode: 400, error: "Bad Request", message: "x", code: "invalid_request" },
    { status: 400 },
  );
const networkFailure = (): Response => {
  throw new TypeError("Failed to fetch");
};

async function passTest(user: ReturnType<typeof userEvent.setup>) {
  const client = createTestQueryClient();
  client.setQueryData(getMeQueryKey(), meFixture);
  const next = vi.fn();
  render(
    <QueryClientProvider client={client}>
      <FieldQueueProvider accountId={accountId} dataRestore={null}>
        <SafetyGateProvider>
          <Probe next={next} />
        </SafetyGateProvider>
      </FieldQueueProvider>
    </QueryClientProvider>,
  );
  await user.click(screen.getByRole("button", { name: "Controleer" }));
  await user.click(await screen.findByRole("button", { name: "Start de toets" }));
  await user.click(await screen.findByRole("button", { name: "Verder" }));
  for (const question of SAFETY_TEST.questions) {
    const right = question.answers.find((answer) => answer.id === question.correctAnswerId)!;
    await user.click(await screen.findByRole("button", { name: right.text }));
  }
  for (const box of screen.getAllByRole("checkbox")) await user.click(box);
  return next;
}

async function copies() {
  const store = await openFieldQueueStore();
  const list = await store.listSent(accountId);
  store.close();
  return list;
}

test("a passed test keeps one copy with the first tap's time and the answer's Date", async () => {
  const sent = mockServer([created]);
  const user = userEvent.setup();
  const next = await passTest(user);
  await user.click(screen.getByRole("button", { name: "Ik ga akkoord" }));
  await waitFor(() => expect(next).toHaveBeenCalledOnce());
  const [copy, ...rest] = await copies();
  expect(rest).toEqual([]);
  expect(copy).toEqual({
    id: sent[0]!.id,
    format: 1,
    accountId,
    kind: "safetyClearance.pass",
    request: {
      method: "POST",
      path: "/api/safety-clearances",
      body: expect.objectContaining({ id: sent[0]!.id, testVersion: SAFETY_TEST.version }),
    },
    queuedAt: sent[0]!.passedAt,
    answeredAt: "2026-12-08T10:00:00.000Z",
  });
});

test("a refused pass keeps nothing", async () => {
  mockServer([refused]);
  const user = userEvent.setup();
  await passTest(user);
  await user.click(screen.getByRole("button", { name: "Ik ga akkoord" }));
  await screen.findByText(/verbinding/i);
  expect(await copies()).toEqual([]);
});

test("a resend after a lost answer keeps one copy", async () => {
  const sent = mockServer([networkFailure, created]);
  const user = userEvent.setup();
  const next = await passTest(user);
  await user.click(screen.getByRole("button", { name: "Ik ga akkoord" }));
  await waitFor(() => expect(sent).toHaveLength(1));
  expect(await copies()).toEqual([]);
  await user.click(await screen.findByRole("button", { name: "Ik ga akkoord" }));
  await waitFor(() => expect(next).toHaveBeenCalledOnce());
  expect(sent).toHaveLength(2);
  expect(await copies()).toHaveLength(1);
});

test("a failing keep goes to Sentry and does not block the pass", async () => {
  storeFault.keep = new Error("disk full");
  mockServer([created]);
  const user = userEvent.setup();
  const next = await passTest(user);
  await user.click(screen.getByRole("button", { name: "Ik ga akkoord" }));
  await waitFor(() => expect(next).toHaveBeenCalledOnce());
  await waitFor(() => expect(captureHandledError).toHaveBeenCalledWith(storeFault.keep));
});
