import {
  contactFixture,
  coordinatorMeFixture,
  healthyFixture,
  meFixture,
  membersWithContactFixture,
  platformAdminMeFixture,
  requestsForReviewFixture,
  workingGroupsFixture,
} from "@padvinder/contracts/fixtures";
import { createTestQueryClient, mockFetch } from "@padvinder/api-client/testing";
import { QueryClientProvider } from "@tanstack/react-query";
import type { RouteObject } from "react-router";
import { render, screen } from "@testing-library/react";
import { createMemoryRouter, RouterProvider } from "react-router";
import { expect, test, vi } from "vitest";
import { appBasename, buildRoutes, isDevCrashOutsideRouter, routes } from "./router";
import { renderApp } from "./testing/render-app";

vi.mock("./hooks/use-service-worker", () => ({
  useServiceWorker: () => ({ needRefresh: false, checking: false, applyUpdate: vi.fn() }),
}));

vi.mock("./safety/safety-gate", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./safety/safety-gate")>()),
  useSafetyGate: () => ({ current: true, requireClearance: vi.fn(), openTest: vi.fn() }),
}));

function renderAt(path: string) {
  // The tabs ask for a running round, to open it again; Vanavond lists the routes.
  mockFetch({
    "/api/me/running-round": { round: null },
    "/api/me": meFixture,
    "/api/map": { organizations: [] },
  });
  render(
    <QueryClientProvider client={createTestQueryClient()}>
      <RouterProvider
        router={createMemoryRouter(routes, { basename: appBasename, initialEntries: [path] })}
      />
    </QueryClientProvider>,
  );
}

test("tab links stay inside the /app/ scope", () => {
  renderAt("/app/");
  expect(screen.getByRole("link", { name: "Vanavond" })).toHaveAttribute("href", "/app/");
  expect(screen.getByRole("link", { name: "Kaart" })).toHaveAttribute("href", "/app/map");
  expect(screen.getByRole("link", { name: "Resultaten" })).toHaveAttribute("href", "/app/results");
  expect(screen.getByRole("link", { name: "Meer" })).toHaveAttribute("href", "/app/more");
});

test("routes match under the basename", () => {
  renderAt("/app/");
  expect(screen.getByRole("heading", { level: 1, name: "Vanavond" })).toBeVisible();
  expect(screen.getByRole("link", { name: "Vanavond" })).toHaveAttribute("aria-current", "page");
});

test("the Kaart route matches, and loads its screen when opened", async () => {
  // No drains: the screen shows its title and no map, which jsdom could not draw.
  mockFetch({ "/api/me": meFixture, "/api/map": { organizations: [] } });
  renderApp("/app/map");
  expect(
    await screen.findByRole("heading", { level: 1, name: "Kaart" }, { timeout: 5000 }),
  ).toBeVisible();
  expect(screen.getByRole("link", { name: "Kaart" })).toHaveAttribute("aria-current", "page");
});

test("a cold start on the Kaart tab shows the tab bar and a spinner while the map's code loads", async () => {
  mockFetch({ "/api/me": meFixture, "/api/map": { organizations: [] } });
  const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
  try {
    render(
      <QueryClientProvider client={createTestQueryClient()}>
        <RouterProvider
          router={createMemoryRouter(routes, {
            basename: appBasename,
            initialEntries: ["/app/map"],
          })}
        />
      </QueryClientProvider>,
    );
    // Before the lazy chunk arrived: the layout with its tabs, and the map's spinner in it.
    expect(screen.getByRole("link", { name: "Kaart" })).toHaveAttribute("aria-current", "page");
    expect(screen.getByRole("status", { name: "De kaart laadt" })).toBeVisible();
    expect(warn.mock.calls.flat().join(" ")).not.toContain("HydrateFallback");
    expect(
      await screen.findByRole("heading", { level: 1, name: "Kaart" }, { timeout: 5000 }),
    ).toBeInTheDocument();
  } finally {
    warn.mockRestore();
  }
});

/** Every path under /more, as written in the route table. */
function morePaths(): string[] {
  // The root route holds RootLayout; the tabbed AppLayout is its child.
  const tabs = routes[0]!.children![0]!;
  const more = tabs.children!.find((route: RouteObject) => route.path === "more")!;
  return more.children!.map((route: RouteObject) => (route.index ? "" : route.path!));
}

test("no route under /more is Dutch, and every sub-screen links back", async () => {
  expect(morePaths()).toEqual([
    "",
    "profile",
    "profile/passkeys",
    "profile/join",
    "safety-test",
    "membership-requests",
    "membership-requests/:requestId",
    "members",
    "members/:membershipId",
    "contact",
    "system",
    "report-problem",
  ]);

  const noord = workingGroupsFixture.find((g) => g.name === "Noord")!;
  const request = requestsForReviewFixture[0]!;
  const member = membersWithContactFixture[1]!;
  const coordinatorAndPlatformAdmin = {
    ...coordinatorMeFixture,
    user: { ...coordinatorMeFixture.user, isPlatformAdmin: true },
  };
  const subScreens: Array<[string, string]> = [
    ["/app/more/profile", "/app/more"],
    ["/app/more/profile/join", "/app/more/profile"],
    ["/app/more/profile/passkeys", "/app/more/profile"],
    ["/app/more/safety-test", "/app/more"],
    ["/app/more/membership-requests", "/app/more"],
    [`/app/more/membership-requests/${request.id}`, "/app/more/membership-requests"],
    ["/app/more/members", "/app/more"],
    [`/app/more/members/${member.membershipId}`, "/app/more/members"],
    ["/app/more/contact", "/app/more"],
    ["/app/more/system", "/app/more"],
    ["/app/more/report-problem", "/app/more"],
  ];
  for (const [path, back] of subScreens) {
    mockFetch({
      "/api/me": coordinatorAndPlatformAdmin,
      "/api/health": healthyFixture,
      "/api/working-groups": { workingGroups: workingGroupsFixture },
      [`/api/working-groups/${noord.id}/membership-requests`]: { membershipRequests: [request] },
      [`/api/working-groups/${noord.id}/members`]: { members: membersWithContactFixture },
      [`/api/membership-requests/${request.id}`]: request,
      "/api/contact": contactFixture,
    });
    const { unmount } = renderApp(path);
    expect(await screen.findByRole("link", { name: "Terug" }), path).toHaveAttribute("href", back);
    // The Meer tab stays the current one.
    expect(screen.getByRole("link", { name: "Meer" }), path).toHaveAttribute(
      "aria-current",
      "page",
    );
    unmount();
  }
});

/** Every path in a route table, joined with its parents' paths. */
function allPaths(list: RouteObject[], parent = ""): string[] {
  return list.flatMap((route) => {
    const path = route.path ? `${parent}/${route.path}` : parent;
    return [...(route.path ? [path] : []), ...allPaths(route.children ?? [], path)];
  });
}

test("the crash routes for the end-to-end tests exist only under the dev server", () => {
  expect(allPaths(buildRoutes({ dev: true }))).toContain("/dev/crash");
  expect(allPaths(buildRoutes({ dev: false })).filter((path) => path.includes("dev"))).toEqual([]);
  expect(isDevCrashOutsideRouter("/app/dev/crash-outside-router", true)).toBe(true);
  expect(isDevCrashOutsideRouter("/app/dev/crash-outside-router", false)).toBe(false);
  expect(isDevCrashOutsideRouter("/app/dev/crash", true)).toBe(false);
});

test("the top route has the crash screen as its error element", () => {
  for (const dev of [true, false]) expect(buildRoutes({ dev })[0]!.errorElement).toBeTruthy();
});

test("the passkeys screen is at /more/profile/passkeys", async () => {
  mockFetch({ "/api/me": platformAdminMeFixture, "/api/passkeys": { passkeys: [] } });
  renderApp("/app/more/profile/passkeys");
  expect(await screen.findByRole("heading", { name: "Toegangssleutels" })).toBeVisible();
});
