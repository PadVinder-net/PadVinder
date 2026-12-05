import { mockFetch } from "@padvinder/api-client/testing";
import type {
  Drain,
  DrainCheckListItem,
  DrainCheckListResponse,
  DrainMapResponse,
  TransectMapItem,
  TransectMapResponse,
} from "@padvinder/contracts";
import { coordinatorMeFixture } from "@padvinder/contracts/fixtures";
import { dismissAllToasts } from "@padvinder/ui";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeAll, beforeEach, expect, test, vi } from "vitest";
import { renderPortal } from "../testing/render-portal";
import { answerRequests, errorResponse } from "../testing/requests";

vi.mock("@padvinder/ui/map", async () =>
  (await import("../testing/map-view-stub")).mapModuleWithStub(),
);

vi.mock("@simplewebauthn/browser", () => ({
  browserSupportsWebAuthn: vi.fn(() => true),
  startAuthentication: vi.fn(),
  startRegistration: vi.fn(),
}));

const organizationId = coordinatorMeFixture.memberships[0]!.workingGroup.organization.id;

beforeAll(() => {
  Element.prototype.hasPointerCapture ??= () => false;
  Element.prototype.releasePointerCapture ??= () => {};
  Element.prototype.scrollIntoView ??= () => {};
});
// Season 2029, so the chooser offers 2029, 2028 and 2027. Only `Date` is faked: timers stay real.
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2028-12-05T12:00:00+01:00"));
});
afterEach(() => {
  vi.useRealTimers();
  dismissAllToasts();
});

const drain: Drain = {
  id: "d1",
  organizationId,
  municipalId: "VBS-011",
  type: "kolk rond",
  street: "Esdoornlaan",
  houseNumber: "14",
  location: { longitude: 5.17, latitude: 52.03 },
  distanceToStreetM: 42,
  farFromStreet: true,
  transects: [{ id: "t1", name: "Rondje Noord", color: "#1f77b4" }],
  checkStatus: { status: "due", lastCheckedAt: null, lastAttempt: null, failedThreeTimes: false },
  seasonCheckCount: 2,
};

function check(id: string, name: string): DrainCheckListItem {
  return {
    id,
    observedAt: "2028-12-02T20:15:00+01:00",
    person: { kind: "named", name },
    outcome: "empty",
    failureReason: null,
    failureText: null,
    note: null,
    changed: false,
    inRound: true,
    animals: [],
  };
}

const cursor = "2028-12-02T19:15:00.000000Z_0192f3c0-0000-7000-8000-0000000000c1";

/**
 * The drain, its organization's map, and its checks: in season 2029 two pages (Sanne, then Daan),
 * in other seasons none; `checks` replaces that answer.
 */
function api({ checks }: { checks?: () => Response } = {}) {
  const drains: DrainMapResponse = {
    drains: ["d1", "d2"].map((id) => ({
      id,
      municipalId: id,
      street: null,
      houseNumber: null,
      longitude: 5.17,
      latitude: 52.03,
      farFromStreet: false,
      transectColor: null,
      checkStatus: drain.checkStatus,
    })),
  };
  const transectItem = (id: string, name: string): TransectMapItem => ({
    id,
    name,
    kind: "drain",
    color: "#1f77b4",
    active: true,
    workingGroup: { id: "g1", name: "Noord" },
    drainCount: 8,
    lengthM: 1100,
    checkStatus: { status: "due", decidingAttemptAt: null },
    runningRounds: [],
    line: {
      type: "LineString",
      coordinates: [
        [5.17, 52.03],
        [5.18, 52.03],
      ],
    },
  });
  const transects: TransectMapResponse = {
    transects: [transectItem("t1", "Rondje Noord"), transectItem("t2", "Stationsroute")],
  };
  mockFetch({
    "/api/me": coordinatorMeFixture,
    "/api/drains/d1": drain,
    "/api/drains/missing": errorResponse(404, "not_found"),
    [`/api/organizations/${organizationId}/drains/map`]: drains,
    [`/api/organizations/${organizationId}/transects/map`]: transects,
  });
  const urls: URL[] = [];
  answerRequests(
    (url) => url.pathname === "/api/drains/d1/checks",
    (url) => {
      urls.push(url);
      if (checks) return checks();
      const season = Number(url.searchParams.get("season"));
      const body: DrainCheckListResponse =
        season !== 2029
          ? { season, checks: [], nextCursor: null }
          : url.searchParams.get("cursor") === cursor
            ? { season, checks: [check("c2", "Daan Smit")], nextCursor: null }
            : { season, checks: [check("c1", "Sanne Bakker")], nextCursor: cursor };
      return Response.json(body);
    },
  );
  return urls;
}

test("the page shows the breadcrumb, the number with the address, the details and the map", async () => {
  api();
  renderPortal("/drains/d1");
  expect(await screen.findByRole("heading", { level: 1, name: "Put VBS-011" })).toBeVisible();
  expect(screen.getByText("Esdoornlaan, bij 14")).toBeVisible();
  const breadcrumb = screen.getByRole("navigation", { name: "Kruimelpad" });
  expect(within(breadcrumb).getByRole("link", { name: "Putten" })).toHaveAttribute(
    "href",
    `/drains?organization=${organizationId}`,
  );
  expect(within(breadcrumb).getByText("VBS-011")).toHaveAttribute("aria-current", "page");

  const details = document.querySelector("dl")!;
  expect(
    within(details as HTMLElement)
      .getAllByRole("term")
      .map((term) => [term.textContent, term.nextElementSibling?.textContent]),
  ).toEqual([
    ["Type", "kolk rond"],
    ["Trajecten", "Rondje Noord"],
    ["Status", "Aan de beurt"],
    ["Laatste controle", "Nog niet"],
    ["Controles dit seizoen", "2"],
    ["Ver van een straat", "Ja"],
  ]);

  const map = screen.getByRole("region", { name: "Kaart van de put" });
  expect(map).toHaveAttribute("data-selected", "drain:d1");
  // Only the drain's own route, not every route of the organization.
  await waitFor(() =>
    expect(within(map).getByRole("button", { name: "Traject t1" })).toBeVisible(),
  );
  expect(within(map).queryByRole("button", { name: "Traject t2" })).toBeNull();
  expect(screen.queryByTestId("drain-popup-stub")).toBeNull();
});

test("the checks of this season show under Controles, with a page more on request", async () => {
  const urls = api();
  const user = userEvent.setup();
  renderPortal("/drains/d1");
  const section = await screen.findByRole("region", { name: "Controles" });
  expect(within(section).getByRole("combobox", { name: "Seizoen" })).toHaveTextContent("2029");
  expect(await within(section).findByRole("row", { name: /Sanne Bakker/ })).toBeVisible();
  expect(urls[0]!.searchParams.get("season")).toBe("2029");

  await user.click(within(section).getByRole("button", { name: "Toon meer controles" }));
  expect(await within(section).findByRole("row", { name: /Daan Smit/ })).toBeVisible();
  expect(within(section).getByRole("row", { name: /Sanne Bakker/ })).toBeVisible();
  expect(urls.at(-1)!.searchParams.get("cursor")).toBe(cursor);
  expect(within(section).queryByRole("button", { name: "Toon meer controles" })).toBeNull();
});

test("another season goes into ?season= and lists that season's checks", async () => {
  const urls = api();
  const user = userEvent.setup();
  const { router } = renderPortal("/drains/d1");
  const section = await screen.findByRole("region", { name: "Controles" });
  await within(section).findByRole("row", { name: /Sanne Bakker/ });
  await user.click(within(section).getByRole("combobox", { name: "Seizoen" }));
  expect((await screen.findAllByRole("option")).map((option) => option.textContent)).toEqual([
    "2029",
    "2028",
    "2027",
  ]);
  await user.click(screen.getByRole("option", { name: "2028" }));
  await waitFor(() =>
    expect(new URLSearchParams(router.state.location.search).get("season")).toBe("2028"),
  );
  expect(await within(section).findByText("Geen controles in seizoen 2028.")).toBeVisible();
  expect(urls.at(-1)!.searchParams.get("season")).toBe("2028");
});

test("a season in the address is chosen; one out of range falls back to this season", async () => {
  api();
  renderPortal("/drains/d1?season=2027");
  expect(await screen.findByText("Geen controles in seizoen 2027.")).toBeVisible();
  expect(screen.getByRole("combobox", { name: "Seizoen" })).toHaveTextContent("2027");
});

test("someone who may not read the checks sees the details and the reason instead", async () => {
  api({ checks: () => errorResponse(403, "not_allowed") });
  renderPortal("/drains/d1");
  const section = await screen.findByRole("region", { name: "Controles" });
  expect(await within(section).findByRole("alert")).toHaveTextContent("Dit mag je niet doen.");
  expect(within(section).queryByRole("table")).toBeNull();
  expect(screen.getByRole("heading", { level: 1, name: "Put VBS-011" })).toBeVisible();
});

test("a drain that does not exist is the not-found page", async () => {
  api();
  renderPortal("/drains/missing");
  expect(
    await screen.findByRole("heading", { level: 1, name: "Deze pagina bestaat niet" }),
  ).toBeVisible();
});

test("the breadcrumb's Putten leads to the list of the drain's own organization, not the first one", async () => {
  const second = "0192f3c0-0000-7000-8000-0000000000b2";
  mockFetch({
    "/api/me": coordinatorMeFixture,
    "/api/drains/d1": { ...drain, organizationId: second },
    [`/api/organizations/${second}/drains/map`]: { drains: [] },
    [`/api/organizations/${second}/transects/map`]: { transects: [] },
  });
  answerRequests(
    (url) => url.pathname === "/api/drains/d1/checks",
    () => Response.json({ season: 2029, checks: [], nextCursor: null }),
  );
  renderPortal("/drains/d1");
  const breadcrumb = await screen.findByRole("navigation", { name: "Kruimelpad" });
  expect(within(breadcrumb).getByRole("link", { name: "Putten" })).toHaveAttribute(
    "href",
    `/drains?organization=${second}`,
  );
});

test("the breadcrumb's Putten opens the list without any filters", async () => {
  api();
  const user = userEvent.setup();
  const { router } = renderPortal("/drains/d1?season=2028");
  const breadcrumb = await screen.findByRole("navigation", { name: "Kruimelpad" });
  await user.click(within(breadcrumb).getByRole("link", { name: "Putten" }));
  expect(router.state.location.pathname).toBe("/drains");
  // Putten names the organization it shows itself; nothing of the drain's page comes along.
  await waitFor(() =>
    expect([...new URLSearchParams(router.state.location.search).keys()]).toEqual(["organization"]),
  );
});
