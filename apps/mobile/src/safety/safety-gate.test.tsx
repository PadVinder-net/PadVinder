import { getMeQueryKey } from "@padvinder/api-client";
import { createTestQueryClient, mockFetch } from "@padvinder/api-client/testing";
import { SAFETY_TEST, seasonOf, type MeResponse } from "@padvinder/contracts";
import { meFixture } from "@padvinder/contracts/fixtures";
import { QueryClientProvider } from "@tanstack/react-query";
import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, test, vi } from "vitest";
import { hasCurrentClearance, SafetyGateProvider, useSafetyGate } from "./safety-gate";

const offlineText = "Je bent offline. Probeer het opnieuw als je weer verbinding hebt.";
const now = new Date();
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

afterEach(() => {
  vi.restoreAllMocks();
});

function Probe({ next }: { next(): void }) {
  const gate = useSafetyGate();
  return (
    <>
      <p>{gate.current ? "Bevoegd" : "Niet bevoegd"}</p>
      <button type="button" onClick={() => gate.requireClearance(next)}>
        Controleer
      </button>
    </>
  );
}

function renderGate(me: MeResponse, next: () => void) {
  const client = createTestQueryClient();
  client.setQueryData(getMeQueryKey(), me);
  render(
    <QueryClientProvider client={client}>
      <SafetyGateProvider>
        <Probe next={next} />
      </SafetyGateProvider>
    </QueryClientProvider>,
  );
  return { client };
}

/** Answers me without a clearance until the test is passed, and records every clearance sent. */
function mockServer(passAnswers: (() => Response)[]) {
  const sent: { id: string; passedAt: string; answers: unknown[] }[] = [];
  let passed = false;
  const { calls } = mockFetch({
    "/api/me": () => (passed ? cleared : meFixture),
    "POST /api/safety-clearances": async (request: Request) => {
      sent.push(await request.json());
      const answer = passAnswers.shift();
      if (!answer) throw new Error("No answer left");
      const response = answer();
      if (response.ok) passed = true;
      return response;
    },
  });
  return { sent, calls };
}

const networkFailure = (): Response => {
  throw new TypeError("Failed to fetch");
};
const created = () => Response.json(clearance, { status: 201 });

async function answerAll(user: ReturnType<typeof userEvent.setup>) {
  for (const question of SAFETY_TEST.questions) {
    const right = question.answers.find((answer) => answer.id === question.correctAnswerId)!;
    await user.click(await screen.findByRole("button", { name: right.text }));
  }
}

async function tickAll(user: ReturnType<typeof userEvent.setup>) {
  for (const box of screen.getAllByRole("checkbox")) await user.click(box);
}

const explanationHeading = () =>
  screen.findByRole("heading", { name: SAFETY_TEST.explanation.title });

test("hasCurrentClearance counts only a clearance of the current season", () => {
  expect(hasCurrentClearance(cleared, now)).toBe(true);
  expect(hasCurrentClearance(meFixture, now)).toBe(false);
  const lastSeason: MeResponse = {
    ...meFixture,
    safetyClearance: { season: seasonOf(now) - 1, passedAt: now.toISOString() },
  };
  expect(hasCurrentClearance(lastSeason, now)).toBe(false);
});

test("with a clearance, the action runs at once", async () => {
  mockFetch({ "/api/me": cleared });
  const next = vi.fn();
  renderGate(cleared, next);
  expect(screen.getByText("Bevoegd")).toBeVisible();
  await userEvent.click(screen.getByRole("button", { name: "Controleer" }));
  expect(next).toHaveBeenCalledOnce();
  expect(screen.queryByText(/Doe eerst de veiligheidstoets/)).toBeNull();
});

test("without a clearance the sheet shows, and Niet nu runs nothing", async () => {
  mockServer([]);
  const next = vi.fn();
  renderGate(meFixture, next);
  await userEvent.click(screen.getByRole("button", { name: "Controleer" }));
  expect(await screen.findByText(/Doe eerst de veiligheidstoets/)).toBeVisible();
  await userEvent.click(screen.getByRole("button", { name: "Niet nu" }));
  await waitFor(() => expect(screen.queryByText(/Doe eerst de veiligheidstoets/)).toBeNull());
  expect(next).not.toHaveBeenCalled();
});

test("passing from the sheet refetches me, closes the test and runs the action once", async () => {
  const { sent } = mockServer([created]);
  const back = vi.spyOn(window.history, "back");
  const user = userEvent.setup();
  const next = vi.fn();
  renderGate(meFixture, next);
  await user.click(screen.getByRole("button", { name: "Controleer" }));
  await user.click(await screen.findByRole("button", { name: "Start de toets" }));
  const dialog = await screen.findByRole("dialog", { name: SAFETY_TEST.explanation.title });
  expect(dialog).toHaveAttribute("aria-modal", "true");
  expect(dialog).toHaveFocus();
  await user.click(screen.getByRole("button", { name: "Verder" }));
  await answerAll(user);
  await tickAll(user);
  await user.click(screen.getByRole("button", { name: "Ik ga akkoord" }));
  await waitFor(() => expect(next).toHaveBeenCalledOnce());
  // The action runs with me already current, and after the test's history entry is gone.
  expect(screen.getByText("Bevoegd")).toBeVisible();
  expect(back).toHaveBeenCalledOnce();
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(sent).toHaveLength(1);
  expect(sent[0]!.answers).toEqual(
    SAFETY_TEST.questions.map((question) => ({
      questionId: question.id,
      answerId: question.correctAnswerId,
    })),
  );
});

test("a wrong answer shows the step and asks again; the next question starts fresh", async () => {
  mockServer([]);
  const user = userEvent.setup();
  renderGate(meFixture, vi.fn());
  await user.click(screen.getByRole("button", { name: "Controleer" }));
  await user.click(await screen.findByRole("button", { name: "Start de toets" }));
  await user.click(await screen.findByRole("button", { name: "Verder" }));
  const [first, second] = SAFETY_TEST.questions;
  const wrong = first!.answers.find((answer) => answer.id !== first!.correctAnswerId)!;
  await user.click(screen.getByRole("button", { name: wrong.text }));
  expect(screen.getByText("Dat klopt niet. Lees deze stap nog eens:")).toBeVisible();
  await user.click(screen.getByRole("button", { name: "Probeer opnieuw" }));
  const right = first!.answers.find((answer) => answer.id === first!.correctAnswerId)!;
  await user.click(screen.getByRole("button", { name: right.text }));
  expect(await screen.findByText(second!.text)).toBeVisible();
  expect(screen.queryByText("Dat klopt niet. Lees deze stap nog eens:")).toBeNull();
});

test("Sluit halfway keeps nothing and removes the history entry: the test starts again at the explanation", async () => {
  mockServer([]);
  const back = vi.spyOn(window.history, "back");
  const user = userEvent.setup();
  const next = vi.fn();
  renderGate(meFixture, next);
  await user.click(screen.getByRole("button", { name: "Controleer" }));
  await user.click(await screen.findByRole("button", { name: "Start de toets" }));
  await user.click(await screen.findByRole("button", { name: "Verder" }));
  await answerAll(user);
  expect(screen.getAllByRole("checkbox")).toHaveLength(3);
  await user.click(screen.getByRole("button", { name: "Sluit" }));
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(back).toHaveBeenCalledOnce();
  await user.click(screen.getByRole("button", { name: "Controleer" }));
  await user.click(await screen.findByRole("button", { name: "Start de toets" }));
  expect(await explanationHeading()).toBeVisible();
  expect(next).not.toHaveBeenCalled();
});

test("the back gesture closes the test and keeps nothing", async () => {
  mockServer([]);
  const user = userEvent.setup();
  const next = vi.fn();
  renderGate(meFixture, next);
  await user.click(screen.getByRole("button", { name: "Controleer" }));
  await user.click(await screen.findByRole("button", { name: "Start de toets" }));
  await user.click(await screen.findByRole("button", { name: "Verder" }));
  window.history.back();
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  await user.click(screen.getByRole("button", { name: "Controleer" }));
  await user.click(await screen.findByRole("button", { name: "Start de toets" }));
  expect(await explanationHeading()).toBeVisible();
  expect(next).not.toHaveBeenCalled();
});

test("offline at Ik ga akkoord shows the text, keeps answers and ticks, and a retry sends the same ID", async () => {
  const { sent } = mockServer([networkFailure, created]);
  const user = userEvent.setup();
  const next = vi.fn();
  renderGate(meFixture, next);
  await user.click(screen.getByRole("button", { name: "Controleer" }));
  await user.click(await screen.findByRole("button", { name: "Start de toets" }));
  await user.click(await screen.findByRole("button", { name: "Verder" }));
  await answerAll(user);
  await tickAll(user);

  // The browser knows it is offline: nothing is sent.
  const onLine = vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
  await user.click(screen.getByRole("button", { name: "Ik ga akkoord" }));
  expect(await screen.findByText(offlineText)).toBeVisible();
  expect(sent).toHaveLength(0);
  for (const box of screen.getAllByRole("checkbox")) expect(box).toBeChecked();

  // The browser thinks it is online, but the request gets no answer.
  onLine.mockReturnValue(true);
  await user.click(screen.getByRole("button", { name: "Ik ga akkoord" }));
  await waitFor(() => expect(sent).toHaveLength(1));
  expect(await screen.findByText(offlineText)).toBeVisible();
  for (const box of screen.getAllByRole("checkbox")) expect(box).toBeChecked();
  expect(next).not.toHaveBeenCalled();

  await user.click(screen.getByRole("button", { name: "Ik ga akkoord" }));
  await waitFor(() => expect(next).toHaveBeenCalledOnce());
  expect(sent).toHaveLength(2);
  expect(sent[1]!.id).toBe(sent[0]!.id);
  expect(sent[1]!.passedAt).toBe(sent[0]!.passedAt);
});

test("a refused test shows the connection text and runs nothing", async () => {
  mockServer([
    () =>
      Response.json(
        { statusCode: 400, error: "Bad Request", message: "x", code: "invalid_request" },
        { status: 400 },
      ),
  ]);
  const user = userEvent.setup();
  const next = vi.fn();
  renderGate(meFixture, next);
  await user.click(screen.getByRole("button", { name: "Controleer" }));
  await user.click(await screen.findByRole("button", { name: "Start de toets" }));
  await user.click(await screen.findByRole("button", { name: "Verder" }));
  await answerAll(user);
  await tickAll(user);
  await user.click(screen.getByRole("button", { name: "Ik ga akkoord" }));
  expect(
    await screen.findByText("Het lukt nu niet. Controleer je verbinding en probeer het opnieuw."),
  ).toBeVisible();
  expect(next).not.toHaveBeenCalled();
});

/** Answers a pass request only when the test calls `answer`. */
function mockHeldServer() {
  let release: (response: Response) => void = () => {};
  const sent: unknown[] = [];
  let passed = false;
  mockFetch({
    "/api/me": () => (passed ? cleared : meFixture),
    "POST /api/safety-clearances": async (request: Request) => {
      sent.push(await request.json());
      const response = await new Promise<Response>((resolve) => {
        release = resolve;
      });
      passed = true;
      return response;
    },
  });
  return { sent, answer: () => release(created()) };
}

async function reachDeclaration(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByRole("button", { name: "Controleer" }));
  await user.click(await screen.findByRole("button", { name: "Start de toets" }));
  await user.click(await screen.findByRole("button", { name: "Verder" }));
  await answerAll(user);
  await tickAll(user);
}

test("a pass that arrives after Sluit runs nothing and leaves a reopened test alone", async () => {
  const server = mockHeldServer();
  const user = userEvent.setup();
  const next = vi.fn();
  const { client } = renderGate(meFixture, next);
  await reachDeclaration(user);
  await user.click(screen.getByRole("button", { name: "Ik ga akkoord" }));
  await waitFor(() => expect(server.sent).toHaveLength(1));
  await user.click(screen.getByRole("button", { name: "Sluit" }));
  await user.click(screen.getByRole("button", { name: "Controleer" }));
  await user.click(await screen.findByRole("button", { name: "Start de toets" }));
  expect(await explanationHeading()).toBeVisible();
  const back = vi.spyOn(window.history, "back");

  server.answer();
  // The clearance is stored all the same: me is refetched and has it.
  await waitFor(() => expect(client.getQueryData(getMeQueryKey())).toEqual(cleared));
  expect(next).not.toHaveBeenCalled();
  expect(back).not.toHaveBeenCalled();
  expect(screen.getByRole("dialog", { name: SAFETY_TEST.explanation.title })).toBeVisible();
});

test("a double tap on Ik ga akkoord runs the action once", async () => {
  const server = mockHeldServer();
  const user = userEvent.setup();
  const next = vi.fn();
  renderGate(meFixture, next);
  await reachDeclaration(user);
  const accept = screen.getByRole("button", { name: "Ik ga akkoord" });
  // Two taps before the button can show that it is sending.
  act(() => {
    accept.click();
    accept.click();
  });
  await waitFor(() => expect(server.sent).toHaveLength(1));
  server.answer();
  await waitFor(() => expect(next).toHaveBeenCalledOnce());
  await new Promise((resolve) => setTimeout(resolve, 50));
  expect(next).toHaveBeenCalledOnce();
  expect(server.sent).toHaveLength(1);
});

test("a request that times out shows the offline text and keeps the ticks", async () => {
  mockServer([
    () => {
      throw new DOMException("Timed out", "TimeoutError");
    },
  ]);
  const user = userEvent.setup();
  const next = vi.fn();
  renderGate(meFixture, next);
  await reachDeclaration(user);
  await user.click(screen.getByRole("button", { name: "Ik ga akkoord" }));
  expect(await screen.findByText(offlineText)).toBeVisible();
  for (const box of screen.getAllByRole("checkbox")) expect(box).toBeChecked();
  expect(screen.getByRole("button", { name: "Ik ga akkoord" })).toBeEnabled();
  expect(next).not.toHaveBeenCalled();
});

test("the back gesture closes the action sheet and runs nothing", async () => {
  mockServer([]);
  const user = userEvent.setup();
  const next = vi.fn();
  renderGate(meFixture, next);
  await user.click(screen.getByRole("button", { name: "Controleer" }));
  expect(await screen.findByText(/Doe eerst de veiligheidstoets/)).toBeVisible();
  window.history.back();
  await waitFor(() => expect(screen.queryByText(/Doe eerst de veiligheidstoets/)).toBeNull());
  expect(next).not.toHaveBeenCalled();
});

test("Niet nu removes the sheet's history entry", async () => {
  mockServer([]);
  const back = vi.spyOn(window.history, "back");
  const user = userEvent.setup();
  renderGate(meFixture, vi.fn());
  await user.click(screen.getByRole("button", { name: "Controleer" }));
  await user.click(await screen.findByRole("button", { name: "Niet nu" }));
  expect(back).toHaveBeenCalledOnce();
});

test("the gate does not fetch me again when it mounts", async () => {
  const { calls } = mockFetch({ "/api/me": meFixture });
  renderGate(meFixture, vi.fn());
  await new Promise((resolve) => setTimeout(resolve, 50));
  expect(calls).not.toContain("/api/me");
});
