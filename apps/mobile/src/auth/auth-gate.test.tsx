import {
  applicantMeFixture,
  healthyFixture,
  meFixture,
  meWithoutNameFixture,
  waitingMeFixture,
} from "@padvinder/contracts/fixtures";
import {
  createQueryClient,
  getHealthOptions,
  getHealthQueryKey,
  getMeQueryKey,
} from "@padvinder/api-client";
import { createTestQueryClient, FakeEventSource, mockFetch } from "@padvinder/api-client/testing";
import { QueryClientProvider, useQuery } from "@tanstack/react-query";
import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, test, vi } from "vitest";
import { connectionMessage, maintenanceMessage } from "@padvinder/ui";
import { AuthGate, OFFLINE_COLD_START_TEXT } from "./auth-gate";
import { readRememberedView, writeRememberedView } from "../screens/map/remembered-view";

const unauthorized = () =>
  Response.json(
    { statusCode: 401, error: "Unauthorized", message: "x", code: "not_logged_in" },
    { status: 401 },
  );

function renderGate(client = createTestQueryClient()) {
  render(
    <QueryClientProvider client={client}>
      <AuthGate>
        <p>de app</p>
      </AuthGate>
    </QueryClientProvider>,
  );
  return client;
}

test("shows the login screen when nobody is logged in", async () => {
  mockFetch({ "/api/me": unauthorized() });
  renderGate();
  expect(await screen.findByRole("heading", { name: "Log in bij PadVinder" })).toBeVisible();
  expect(screen.queryByText("de app")).toBeNull();
});

test("shows a loading text first", () => {
  mockFetch({ "/api/me": meFixture });
  renderGate();
  expect(screen.getByText("PadVinder laden…")).toBeVisible();
});

test("asks for the name when it is empty", async () => {
  mockFetch({ "/api/me": meWithoutNameFixture });
  renderGate();
  expect(await screen.findByRole("heading", { name: "Hoe heet je?" })).toBeVisible();
  expect(screen.queryByText("de app")).toBeNull();
});

test("saving the name shows the app", async () => {
  mockFetch({ "/api/me": meWithoutNameFixture, "PATCH /api/me": meFixture });
  renderGate();
  await userEvent.type(await screen.findByLabelText("Naam"), "Noor de Vries");
  await userEvent.click(screen.getByRole("button", { name: "Ga verder" }));
  expect(await screen.findByText("de app")).toBeVisible();
});

test("an applicant sees the picker, not the app", async () => {
  mockFetch({ "/api/me": applicantMeFixture, "/api/working-groups": { workingGroups: [] } });
  renderGate();
  expect(await screen.findByRole("heading", { name: "Kies je werkgroep" })).toBeVisible();
  expect(screen.queryByText("de app")).toBeNull();
});

test("a waiting applicant sees the waiting screen, not the app", async () => {
  mockFetch({ "/api/me": waitingMeFixture });
  renderGate();
  expect(await screen.findByRole("heading", { name: "Welkom!" })).toBeVisible();
  expect(screen.queryByText("de app")).toBeNull();
});

test("the live stream is open while someone is logged in, and not on the login screen", async () => {
  const opened: string[] = [];
  const Original = globalThis.EventSource;
  globalThis.EventSource = class extends (Original as unknown as { new (): object }) {
    constructor(url: string) {
      super();
      opened.push(url);
    }
  } as unknown as typeof EventSource;
  try {
    mockFetch({ "/api/me": unauthorized() });
    const { unmount } = render(
      <QueryClientProvider client={createTestQueryClient()}>
        <AuthGate>
          <p>de app</p>
        </AuthGate>
      </QueryClientProvider>,
    );
    await screen.findByRole("heading", { name: "Log in bij PadVinder" });
    expect(opened).toEqual([]);
    unmount();
    mockFetch({ "/api/me": waitingMeFixture });
    renderGate();
    await screen.findByRole("heading", { name: "Welkom!" });
    expect(opened).toEqual(["/api/events"]);
  } finally {
    globalThis.EventSource = Original;
  }
});

test("access-changed turns the waiting screen into the app; a refused stream after the session ended shows the login screen and stays closed", async () => {
  FakeEventSource.instances = [];
  vi.stubGlobal("EventSource", FakeEventSource);
  vi.useFakeTimers({ shouldAdvanceTime: true });
  try {
    const routes: Record<string, unknown> = { "/api/me": waitingMeFixture };
    mockFetch(routes);
    renderGate();
    await screen.findByRole("heading", { name: "Welkom!" });
    const source = FakeEventSource.instances[0]!;
    routes["/api/me"] = meFixture;
    source.emit(
      "access-changed",
      JSON.stringify({ type: "access-changed", userId: waitingMeFixture.user.id }),
    );
    expect(await screen.findByText("de app")).toBeVisible();

    // Logged out elsewhere: the server refuses the stream, me is asked again and is gone.
    routes["/api/me"] = unauthorized();
    source.fail(true);
    expect(await screen.findByRole("heading", { name: "Log in bij PadVinder" })).toBeVisible();
    // The gate unmounted the live updates, which cancelled the pause before opening it again.
    await vi.advanceTimersByTimeAsync(120_000);
    expect(FakeEventSource.instances).toHaveLength(1);
  } finally {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  }
});

test("shows the app for a user with a name", async () => {
  mockFetch({ "/api/me": meFixture });
  renderGate();
  expect(await screen.findByText("de app")).toBeVisible();
});

test("a server error shows the retry message, not the login screen", async () => {
  mockFetch({ "/api/me": new Response("boom", { status: 500 }) });
  renderGate();
  expect(
    await screen.findByText("Het lukt nu niet. Controleer je verbinding en probeer het opnieuw."),
  ).toBeVisible();
  expect(screen.getByRole("button", { name: "Probeer opnieuw" })).toBeVisible();
  expect(screen.queryByRole("heading", { name: "Log in bij PadVinder" })).toBeNull();
});

test("the retry screen shows the maintenance text", async () => {
  mockFetch({
    "/api/me": Response.json(
      {
        statusCode: 503,
        error: "Service Unavailable",
        message: "PadVinder is in maintenance.",
        code: "maintenance",
      },
      { status: 503 },
    ),
  });
  renderGate();
  expect(await screen.findByText(maintenanceMessage)).toBeVisible();
  expect(screen.getByRole("button", { name: "Probeer opnieuw" })).toBeVisible();
  expect(screen.queryByText(OFFLINE_COLD_START_TEXT)).toBeNull();
  expect(screen.queryByText(connectionMessage)).toBeNull();
});

test("after a failure on the network, the gate tries again when the connection is back", async () => {
  let reachable = false;
  mockFetch({
    "/api/me": () => {
      if (!reachable) throw new TypeError("Failed to fetch");
      return meFixture;
    },
  });
  renderGate();
  expect(await screen.findByRole("button", { name: "Probeer opnieuw" })).toBeVisible();

  reachable = true;
  act(() => window.dispatchEvent(new Event("online")));
  expect(await screen.findByText("de app")).toBeVisible();
});

const offlineText =
  "Je bent offline. Wat je hebt bewaard, blijft op je telefoon. PadVinder gaat verder als je weer verbinding hebt.";

test("a start without a connection says the phone keeps what was saved", async () => {
  mockFetch({
    "/api/me": () => {
      throw new TypeError("Failed to fetch");
    },
  });
  renderGate();
  expect(await screen.findByText(offlineText)).toBeVisible();
  expect(screen.getByRole("button", { name: "Probeer opnieuw" })).toBeVisible();
});

test("a start while the browser says offline says so, also when the answer is an error", async () => {
  const onLine = vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
  try {
    mockFetch({ "/api/me": new Response("boom", { status: 500 }) });
    renderGate();
    expect(await screen.findByText(offlineText)).toBeVisible();
  } finally {
    onLine.mockRestore();
  }
});

test("after a failure on the network, the gate tries again when the app comes to the front", async () => {
  let reachable = false;
  mockFetch({
    "/api/me": () => {
      if (!reachable) throw new TypeError("Failed to fetch");
      return meFixture;
    },
  });
  renderGate();
  expect(await screen.findByRole("button", { name: "Probeer opnieuw" })).toBeVisible();

  reachable = true;
  // As in a browser, the event bubbles to the window, where TanStack Query listens for it.
  act(() => document.dispatchEvent(new Event("visibilitychange", { bubbles: true })));
  expect(await screen.findByText("de app")).toBeVisible();
});

function Probe() {
  useQuery(getHealthOptions());
  return <p>de app</p>;
}

test("a 401 on another query brings back the login screen", async () => {
  const routes: Record<string, unknown> = { "/api/me": meFixture, "/api/health": healthyFixture };
  mockFetch(routes);
  const client = createQueryClient();
  client.setDefaultOptions({ queries: { retry: false } });
  render(
    <QueryClientProvider client={client}>
      <AuthGate>
        <Probe />
      </AuthGate>
    </QueryClientProvider>,
  );
  expect(await screen.findByText("de app")).toBeVisible();
  // The session ends: the next health request and the next /api/me both answer 401.
  routes["/api/me"] = unauthorized();
  routes["/api/health"] = unauthorized();
  await client.invalidateQueries({ queryKey: getHealthQueryKey() });
  expect(await screen.findByRole("heading", { name: "Log in bij PadVinder" })).toBeVisible();
  // What the previous user saw is gone, so the next one on this phone does not see it.
  expect(client.getQueryData(getHealthQueryKey())).toBeUndefined();
});

test("logging out forgets the remembered map view", async () => {
  localStorage.clear();
  writeRememberedView("u1", { longitude: 5.17, latitude: 52.03, zoom: 15 });
  const routes: Record<string, unknown> = { "/api/me": meFixture, "/api/health": healthyFixture };
  mockFetch(routes);
  const client = createQueryClient();
  client.setDefaultOptions({ queries: { retry: false } });
  render(
    <QueryClientProvider client={client}>
      <AuthGate>
        <Probe />
      </AuthGate>
    </QueryClientProvider>,
  );
  expect(await screen.findByText("de app")).toBeVisible();
  // Still logged in: the view stays.
  expect(readRememberedView("u1", [5.1, 52, 5.2, 52.1])).not.toBeNull();
  routes["/api/me"] = unauthorized();
  routes["/api/health"] = unauthorized();
  await client.invalidateQueries({ queryKey: getHealthQueryKey() });
  expect(await screen.findByRole("heading", { name: "Log in bij PadVinder" })).toBeVisible();
  expect(readRememberedView("u1", [5.1, 52, 5.2, 52.1])).toBeNull();
});

test("a start without a session forgets the remembered map view", async () => {
  localStorage.clear();
  writeRememberedView("u1", { longitude: 5.17, latitude: 52.03, zoom: 15 });
  mockFetch({ "/api/me": unauthorized() });
  renderGate();
  expect(await screen.findByRole("heading", { name: "Log in bij PadVinder" })).toBeVisible();
  expect(readRememberedView("u1", [5.1, 52, 5.2, 52.1])).toBeNull();
});

async function logIn() {
  await userEvent.type(await screen.findByLabelText("E-mailadres"), "noor@example.test");
  await userEvent.click(screen.getByRole("button", { name: "Stuur code" }));
  await userEvent.type(await screen.findByLabelText("Code"), "123456");
}

const authRoutes = {
  "/api/auth/email-otp/send-verification-otp": { success: true },
  "/api/auth/sign-in/email-otp": { user: { id: "u1", email: "noor@example.test" } },
};

test("logging in shows the app", async () => {
  const routes: Record<string, unknown> = { "/api/me": unauthorized(), ...authRoutes };
  mockFetch(routes);
  renderGate();
  await screen.findByRole("heading", { name: "Log in bij PadVinder" });
  routes["/api/me"] = meFixture;
  await logIn();
  expect(await screen.findByText("de app")).toBeVisible();
});

test("when /api/me fails right after logging in, the retry screen shows, not the login screen", async () => {
  const routes: Record<string, unknown> = { "/api/me": unauthorized(), ...authRoutes };
  mockFetch(routes);
  renderGate();
  await screen.findByRole("heading", { name: "Log in bij PadVinder" });
  routes["/api/me"] = new Response("boom", { status: 500 });
  await logIn();
  const retry = await screen.findByRole("button", { name: "Probeer opnieuw" });
  expect(screen.queryByRole("heading", { name: "Log in bij PadVinder" })).toBeNull();
  routes["/api/me"] = meFixture;
  await userEvent.click(retry);
  expect(await screen.findByText("de app")).toBeVisible();
});

test("logging in drops data cached before it", async () => {
  const routes: Record<string, unknown> = { "/api/me": unauthorized(), ...authRoutes };
  mockFetch(routes);
  const client = createTestQueryClient();
  client.setQueryData(getHealthQueryKey(), healthyFixture);
  renderGate(client);
  await screen.findByRole("heading", { name: "Log in bij PadVinder" });
  routes["/api/me"] = meFixture;
  await logIn();
  expect(await screen.findByText("de app")).toBeVisible();
  expect(client.getQueryData(getHealthQueryKey())).toBeUndefined();
});

test("a failed background refetch keeps the app", async () => {
  const routes: Record<string, unknown> = { "/api/me": meFixture };
  mockFetch(routes);
  const client = renderGate();
  expect(await screen.findByText("de app")).toBeVisible();
  routes["/api/me"] = new Response("boom", { status: 500 });
  await client.refetchQueries({ queryKey: getMeQueryKey() });
  expect(client.getQueryState(getMeQueryKey())?.status).toBe("error");
  expect(screen.getByText("de app")).toBeVisible();
  expect(screen.queryByRole("button", { name: "Probeer opnieuw" })).toBeNull();
});

test("the login screen has no passkey button and no word toegangssleutel", async () => {
  mockFetch({ "/api/me": unauthorized() });
  renderGate();
  await screen.findByRole("heading", { name: "Log in bij PadVinder" });
  expect(screen.queryByRole("button", { name: /toegangssleutel/i })).toBeNull();
  expect(screen.queryByText(/toegangssleutel/i)).toBeNull();
});
