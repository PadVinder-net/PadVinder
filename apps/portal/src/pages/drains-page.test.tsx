import { createQueryClient } from "@padvinder/api-client";
import { mockFetch } from "@padvinder/api-client/testing";
import type {
  Drain,
  DrainCheckListResponse,
  DrainListResponse,
  DrainMapResponse,
  MeResponse,
  TransectMapResponse,
} from "@padvinder/contracts";
import {
  coordinatorMeFixture,
  organizationsFixture,
  platformAdminMeFixture,
  twoOrganizationsMeFixture,
} from "@padvinder/contracts/fixtures";
import { dismissAllToasts } from "@padvinder/ui";
import { QueryClient } from "@tanstack/react-query";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeAll, expect, test, vi } from "vitest";
import { stubEaseTo } from "../testing/map-view-stub";
import { renderPortal } from "../testing/render-portal";
import { answerRequests, errorResponse, recordRequests } from "../testing/requests";

vi.mock("@padvinder/ui/map", async () =>
  (await import("../testing/map-view-stub")).mapModuleWithStub(),
);

vi.mock("@simplewebauthn/browser", () => ({
  browserSupportsWebAuthn: vi.fn(() => true),
  startAuthentication: vi.fn(),
  startRegistration: vi.fn(),
}));

const voorbeeldstad = "0192f3c0-0000-7000-8000-0000000000a1";
const overstad = "0192f3c0-0000-7000-8000-0000000000a2";

beforeAll(() => {
  Element.prototype.hasPointerCapture ??= () => false;
  Element.prototype.releasePointerCapture ??= () => {};
  Element.prototype.scrollIntoView ??= () => {};
});
afterEach(() => {
  dismissAllToasts();
  stubEaseTo.mockClear();
});

function drain(id: string, organizationId: string, municipalId: string, extra?: Partial<Drain>) {
  return {
    id,
    organizationId,
    municipalId,
    type: "Straatkolk",
    street: "Esdoornlaan",
    houseNumber: "14",
    location: { longitude: 5.17, latitude: 52.03 },
    distanceToStreetM: 3,
    farFromStreet: false,
    transects: [],
    checkStatus: { status: "due", lastCheckedAt: null, lastAttempt: null, failedThreeTimes: false },
    seasonCheckCount: 0,
    ...extra,
  } satisfies Drain;
}

const d1 = drain("d1", voorbeeldstad, "VBS-001");
const d2 = drain("d2", voorbeeldstad, "VBS-002", { street: null, houseNumber: null });
const d3 = drain("d3", overstad, "OVR-001");

/**
 * A fake drains API: lists, map points and single drains by organization. `pages` splits the
 * first organization's list in pages by cursor; the URLs it was asked are kept.
 */
function fakeApi(me: MeResponse, { pages = false }: { pages?: boolean } = {}) {
  mockFetch({ "/api/me": me, "/api/organizations": { organizations: organizationsFixture } });
  const urls: URL[] = [];
  const all = [d1, d2, d3];
  answerRequests(
    (url) => /^\/api\/organizations\/[^/]+\/transects\/map$/.test(url.pathname),
    (url) => {
      urls.push(url);
      const body: TransectMapResponse = {
        transects: [
          {
            id: "t1",
            name: "Rondje Noord",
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
          },
        ],
      };
      return Response.json(body);
    },
  );
  answerRequests(
    (url) => /^\/api\/drains\/[^/]+\/checks$/.test(url.pathname),
    (url) => {
      urls.push(url);
      const body: DrainCheckListResponse = {
        season: 2027,
        checks:
          url.pathname === "/api/drains/d1/checks"
            ? [
                {
                  id: "0192f3c0-0000-7000-8000-0000000000c1",
                  observedAt: "2026-12-02T20:15:00+01:00",
                  person: { kind: "named", name: "Sanne de Vries" },
                  outcome: "empty",
                  failureReason: null,
                  failureText: null,
                  note: null,
                  changed: false,
                  inRound: true,
                  animals: [],
                },
              ]
            : [],
        nextCursor: null,
      };
      return Response.json(body);
    },
  );
  answerRequests(
    (url) => /^\/api\/(organizations\/[^/]+\/drains(\/map)?|drains\/[^/]+)$/.test(url.pathname),
    (url) => {
      urls.push(url);
      const single = /^\/api\/drains\/([^/]+)$/.exec(url.pathname);
      if (single) {
        const found = all.find((candidate) => candidate.id === single[1]);
        return found ? Response.json(found) : errorResponse(404, "not_found");
      }
      const organizationId = url.pathname.split("/")[3]!;
      const own = all.filter((candidate) => candidate.organizationId === organizationId);
      const search = url.searchParams.get("search");
      const matching = own.filter(
        (candidate) =>
          (!search ||
            candidate.street?.includes(search) ||
            candidate.municipalId.includes(search)) &&
          (url.searchParams.get("filter") !== "farFromStreet" || candidate.farFromStreet),
      );
      if (url.pathname.endsWith("/map")) {
        const body: DrainMapResponse = {
          drains: matching.map((candidate) => ({
            id: candidate.id,
            municipalId: candidate.municipalId,
            street: candidate.street,
            houseNumber: candidate.houseNumber,
            longitude: candidate.location.longitude,
            latitude: candidate.location.latitude,
            farFromStreet: candidate.farFromStreet,
            transectColor: null,
            checkStatus: candidate.checkStatus,
          })),
        };
        return Response.json(body);
      }
      const second = url.searchParams.get("cursor") === "next";
      const slice = pages ? (second ? matching.slice(1) : matching.slice(0, 1)) : matching;
      const body: DrainListResponse = {
        drains: slice,
        nextCursor: pages && !second ? "next" : null,
        matchingCount: matching.length,
        organizationCount: own.length,
      };
      return Response.json(body);
    },
  );
  return urls;
}

const organizationAdminMe: MeResponse = {
  ...coordinatorMeFixture,
  organizationAdminOf: [{ id: voorbeeldstad, name: "Paddentrek Voorbeeldstad" }],
};

/** A coordinator of a group in each organization, and admin of Overstad. */
const bothMe: MeResponse = {
  ...twoOrganizationsMeFixture,
  memberships: twoOrganizationsMeFixture.memberships.map((membership) => ({
    ...membership,
    isCoordinator: true,
  })),
};

test("a coordinator sees the drains without the admin buttons", async () => {
  fakeApi(coordinatorMeFixture);
  renderPortal("/drains");
  expect(await screen.findByRole("row", { name: /VBS-001/ })).toBeInTheDocument();
  expect(screen.getByRole("heading", { level: 1, name: "Putten" })).toBeInTheDocument();
  expect(screen.getByText("2 putten")).toBeInTheDocument();
  expect(screen.getByRole("row", { name: /VBS-001.*Esdoornlaan, bij 14.*geen/ })).toBeVisible();
  expect(screen.getByRole("row", { name: /VBS-002.*–/ })).toBeVisible();
  expect(screen.queryByRole("button", { name: "Download putten" })).not.toBeInTheDocument();
  expect(screen.queryByRole("link", { name: "Importeer putten" })).not.toBeInTheDocument();
  expect(screen.queryByRole("combobox", { name: "Organisatie" })).not.toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Put d1" })).toBeInTheDocument();
});

test("an admin sees Download putten and Importeer putten, linking with the organization", async () => {
  fakeApi(organizationAdminMe);
  renderPortal("/drains");
  expect(await screen.findByRole("button", { name: "Download putten" })).toBeInTheDocument();
  expect(screen.getByRole("link", { name: "Importeer putten" })).toHaveAttribute(
    "href",
    `/drains/import?organization=${voorbeeldstad}`,
  );
});

test("Download putten asks for the file, and a refusal shows its Dutch text", async () => {
  fakeApi(organizationAdminMe);
  const user = userEvent.setup();
  answerRequests(
    (url) => url.pathname.endsWith("/drains/download"),
    () => errorResponse(403, "not_allowed"),
  );
  const requests = recordRequests();
  renderPortal("/drains");
  await user.click(await screen.findByRole("button", { name: "Download putten" }));
  await waitFor(() =>
    expect(requests.some((request) => request.path.endsWith("/drains/download"))).toBe(true),
  );
  expect(await screen.findByText("Dit mag je niet doen.")).toBeInTheDocument();
});

test("a download that needs a passkey opens the confirmation and shows no error toast", async () => {
  fakeApi({
    ...organizationAdminMe,
    user: { ...organizationAdminMe.user, hasPasskey: true },
    adminConfirmedUntil: null,
  });
  const user = userEvent.setup();
  answerRequests(
    (url) => url.pathname.endsWith("/drains/download"),
    () => errorResponse(403, "passkey_required"),
  );
  renderPortal("/drains", createQueryClient());
  await user.click(await screen.findByRole("button", { name: "Download putten" }));
  expect(await screen.findByRole("dialog", { name: "Bevestig dat jij het bent" })).toBeVisible();
  expect(screen.queryByText("Bevestig eerst met je toegangssleutel.")).toBeNull();
});

test("hovering a row accents the drain on the map, and hovering the drain accents the row", async () => {
  fakeApi(coordinatorMeFixture);
  const user = userEvent.setup();
  renderPortal("/drains");
  await screen.findByRole("row", { name: /VBS-001/ });
  await screen.findByRole("button", { name: "Put d1" });
  await user.hover(screen.getByRole("row", { name: /VBS-001/ }));
  expect(screen.getByTestId("map-view-stub")).toHaveAttribute("data-hovered", "drain:d1");
  await user.unhover(screen.getByRole("row", { name: /VBS-001/ }));
  await user.hover(screen.getByRole("button", { name: "Put d2" }));
  expect(screen.getByRole("row", { name: /VBS-002/ })).toHaveAttribute("data-hovered", "true");
});

test("clicking a drain on the map opens /drains/{id} with the same search, and Back returns to the list", async () => {
  fakeApi(coordinatorMeFixture);
  const user = userEvent.setup();
  const { router } = renderPortal("/drains?search=VBS");
  await user.click(await screen.findByRole("button", { name: "Put d2" }));
  await waitFor(() => expect(router.state.location.pathname).toBe("/drains/d2"));
  expect(new URLSearchParams(router.state.location.search).get("search")).toBe("VBS");
  expect(screen.getByTestId("map-view-stub")).toHaveAttribute("data-selected", "drain:d2");
  const popup = await screen.findByTestId("drain-popup-stub");
  expect(popup).toHaveTextContent("VBS-002");
  await waitFor(() => expect(stubEaseTo).toHaveBeenCalledWith({ center: [5.17, 52.03], zoom: 17 }));

  await user.click(within(popup).getByRole("button", { name: "Sluit popup" }));
  await waitFor(() => expect(router.state.location.pathname).toBe("/drains"));
  expect(new URLSearchParams(router.state.location.search).get("search")).toBe("VBS");
  expect(screen.queryByTestId("drain-popup-stub")).not.toBeInTheDocument();
});

test("clicking a row opens the drain too", async () => {
  fakeApi(coordinatorMeFixture);
  const user = userEvent.setup();
  const { router } = renderPortal("/drains");
  await user.click(await screen.findByRole("row", { name: /VBS-001/ }));
  await waitFor(() => expect(router.state.location.pathname).toBe("/drains/d1"));
});

test("search and filter go into the address and to the server", async () => {
  const urls = fakeApi(coordinatorMeFixture);
  const user = userEvent.setup();
  const { router } = renderPortal("/drains");
  await screen.findByRole("row", { name: /VBS-001/ });
  await user.type(
    screen.getByRole("searchbox", { name: "Zoek op putnummer of straat" }),
    "Esdoorn",
  );
  await user.click(screen.getByRole("radio", { name: "Ver van een straat" }));
  await waitFor(() => {
    const params = new URLSearchParams(router.state.location.search);
    expect(params.get("search")).toBe("Esdoorn");
    expect(params.get("filter")).toBe("farFromStreet");
  });
  await waitFor(() =>
    expect(
      urls.some(
        (url) =>
          url.pathname.endsWith("/drains") &&
          url.searchParams.get("search") === "Esdoorn" &&
          url.searchParams.get("filter") === "farFromStreet",
      ),
    ).toBe(true),
  );
  expect(await screen.findByText("Geen putten gevonden.")).toBeInTheDocument();

  await user.click(screen.getByRole("radio", { name: "Alles" }));
  await waitFor(() =>
    expect(new URLSearchParams(router.state.location.search).has("filter")).toBe(false),
  );
});

test("searching while typing keeps the search box, the filters and the map mounted", async () => {
  fakeApi(coordinatorMeFixture);
  const user = userEvent.setup();
  const { router } = renderPortal("/drains");
  await screen.findByRole("row", { name: /VBS-001/ });
  const box = screen.getByRole("searchbox", { name: "Zoek op putnummer of straat" });
  const mount = screen.getByTestId("map-view-stub").getAttribute("data-mount");
  await user.type(box, "Esd");
  await waitFor(() =>
    expect(new URLSearchParams(router.state.location.search).get("search")).toBe("Esd"),
  );
  // The new list is loading or loaded; either way the controls stayed.
  expect(screen.getByRole("searchbox", { name: "Zoek op putnummer of straat" })).toBe(box);
  expect(box).toHaveFocus();
  await user.type(box, "oorn");
  expect(box).toHaveValue("Esdoorn");
  expect(screen.getByRole("radio", { name: "Alles" })).toBeInTheDocument();
  expect(screen.getByTestId("map-view-stub")).toHaveAttribute("data-mount", mount!);
  await waitFor(() =>
    expect(new URLSearchParams(router.state.location.search).get("search")).toBe("Esdoorn"),
  );
  expect(await screen.findByRole("row", { name: /VBS-001/ })).toBeInTheDocument();
  expect(box).toHaveFocus();
  expect(screen.getByTestId("map-view-stub")).toHaveAttribute("data-mount", mount!);
});

test("a link to a drain of another organization switches to that organization", async () => {
  const urls = fakeApi(bothMe);
  const { router } = renderPortal(`/drains/d3?organization=${voorbeeldstad}`);
  expect(await screen.findByRole("row", { name: /OVR-001/ })).toBeInTheDocument();
  await waitFor(() =>
    expect(new URLSearchParams(router.state.location.search).get("organization")).toBe(overstad),
  );
  expect(screen.queryByRole("row", { name: /VBS-001/ })).not.toBeInTheDocument();
  expect(screen.getByTestId("map-view-stub")).toHaveAttribute("data-selected", "drain:d3");
  expect(await screen.findByTestId("drain-popup-stub")).toHaveTextContent("OVR-001");
  expect(urls.some((url) => url.pathname === `/api/organizations/${overstad}/drains/map`)).toBe(
    true,
  );
});

test("a link to a drain without an organization opens the drain's organization", async () => {
  fakeApi(bothMe);
  const { router } = renderPortal("/drains/d3");
  expect(await screen.findByRole("row", { name: /OVR-001/ })).toBeInTheDocument();
  await waitFor(() =>
    expect(new URLSearchParams(router.state.location.search).get("organization")).toBe(overstad),
  );
});

test("choosing another organization goes to its list without the drain, search or filter", async () => {
  fakeApi(bothMe);
  const user = userEvent.setup();
  const { router } = renderPortal(
    `/drains/d3?organization=${overstad}&search=OVR&filter=farFromStreet`,
  );
  await user.click(await screen.findByRole("combobox", { name: "Organisatie" }));
  await user.click(await screen.findByRole("option", { name: "Paddentrek Voorbeeldstad" }));
  await waitFor(() => expect(router.state.location.pathname).toBe("/drains"));
  expect(router.state.location.search).toBe(`?organization=${voorbeeldstad}`);
  expect(await screen.findByRole("row", { name: /VBS-001/ })).toBeInTheDocument();
});

test("a drain that does not exist says so, with a way back", async () => {
  fakeApi(coordinatorMeFixture);
  const user = userEvent.setup();
  const { router } = renderPortal(`/drains/missing?organization=${voorbeeldstad}&search=VBS`);
  expect(await screen.findByText("Deze put bestaat niet.")).toBeInTheDocument();
  // The list and the map are still there.
  expect(await screen.findByRole("row", { name: /VBS-001/ })).toBeInTheDocument();
  expect(screen.getByTestId("map-view-stub")).not.toHaveAttribute("data-selected");
  expect(screen.queryByTestId("drain-popup-stub")).not.toBeInTheDocument();
  await user.click(screen.getByRole("link", { name: "Terug naar de putten" }));
  await waitFor(() => expect(router.state.location.pathname).toBe("/drains"));
  expect(new URLSearchParams(router.state.location.search).get("search")).toBe("VBS");
  expect(screen.queryByText("Deze put bestaat niet.")).not.toBeInTheDocument();
});

test("Toon meer putten loads the next page", async () => {
  fakeApi(coordinatorMeFixture, { pages: true });
  const user = userEvent.setup();
  renderPortal("/drains");
  await screen.findByRole("row", { name: /VBS-001/ });
  expect(screen.queryByRole("row", { name: /VBS-002/ })).not.toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: "Toon meer putten" }));
  expect(await screen.findByRole("row", { name: /VBS-002/ })).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Toon meer putten" })).not.toBeInTheDocument();
});

test("an organization without drains says so; admins are told how to add them", async () => {
  mockFetch({
    "/api/me": organizationAdminMe,
    [`/api/organizations/${voorbeeldstad}/drains`]: {
      drains: [],
      nextCursor: null,
      matchingCount: 0,
      organizationCount: 0,
    },
    [`/api/organizations/${voorbeeldstad}/drains/map`]: { drains: [] },
  });
  renderPortal("/drains");
  expect(await screen.findByText(/Nog geen putten\./)).toHaveTextContent(
    "Importeer putten uit het bestand van de gemeente.",
  );
  expect(screen.getByText("0 putten")).toBeInTheDocument();
});

test("a platform admin chooses among all organizations", async () => {
  fakeApi(platformAdminMeFixture);
  renderPortal("/drains");
  expect(await screen.findByRole("combobox", { name: "Organisatie" })).toBeInTheDocument();
  expect(await screen.findByRole("button", { name: "Download putten" })).toBeInTheDocument();
});

test("someone who manages nothing sees the not-found page", async () => {
  fakeApi({ ...coordinatorMeFixture, memberships: [] });
  renderPortal("/drains");
  expect(
    await screen.findByRole("heading", { level: 1, name: "Deze pagina bestaat niet" }),
  ).toBeInTheDocument();
});

test("a failed first load shows the load error", async () => {
  mockFetch({ "/api/me": coordinatorMeFixture });
  answerRequests(
    (url) => url.pathname.includes("/drains"),
    () => errorResponse(500, "internal_error"),
  );
  // The list retries a failed load three times; here the retries come at once.
  renderPortal(
    "/drains",
    new QueryClient({ defaultOptions: { queries: { retry: false, retryDelay: 0 } } }),
  );
  expect(await screen.findByRole("button", { name: "Probeer opnieuw" })).toBeInTheDocument();
});

test("Niet in een traject filters through the server", async () => {
  const urls = fakeApi(coordinatorMeFixture);
  const user = userEvent.setup();
  renderPortal("/drains");
  await user.click(await screen.findByRole("radio", { name: "Niet in een traject" }));
  await waitFor(() =>
    expect(
      urls.some(
        (url) =>
          url.pathname.endsWith("/drains") && url.searchParams.get("filter") === "notInTransect",
      ),
    ).toBe(true),
  );
});

test("the map shows the active transects, and the legend names each with its length", async () => {
  const urls = fakeApi(coordinatorMeFixture);
  renderPortal("/drains");
  expect(await screen.findByRole("button", { name: "Traject t1" })).toBeInTheDocument();
  const legend = screen.getByRole("list", { name: "Legenda" });
  expect(
    within(legend)
      .getAllByRole("listitem")
      .map((item) => item.textContent),
  ).toEqual(["Rondje Noord · 1,1 km", "niet in een traject", "ver van een straat"]);
  expect(
    urls.some(
      (url) =>
        url.pathname.endsWith("/transects/map") && url.searchParams.get("status") === "active",
    ),
  ).toBe(true);
});

test("a click on a transect line opens it", async () => {
  fakeApi(coordinatorMeFixture);
  const user = userEvent.setup();
  const { router } = renderPortal("/drains");
  await user.click(await screen.findByRole("button", { name: "Traject t1" }));
  await waitFor(() => expect(router.state.location.pathname).toBe("/transects/t1"));
});

test.each([
  ["due", "Aan de beurt"],
  ["failedThreeTimes", "3x niet gelukt"],
] as const)("the address's ?filter=%s chooses %s and goes to the server", async (filter, label) => {
  const urls = fakeApi(coordinatorMeFixture);
  renderPortal(`/drains?filter=${filter}`);
  expect(await screen.findByRole("radio", { name: label })).toBeChecked();
  await waitFor(() =>
    expect(
      urls.some(
        (url) => url.pathname.endsWith("/drains") && url.searchParams.get("filter") === filter,
      ),
    ).toBe(true),
  );
});

test("a selected drain shows its checks beside the table, and Sluit closes it", async () => {
  fakeApi(coordinatorMeFixture);
  const user = userEvent.setup();
  const { router } = renderPortal("/drains/d1?search=VBS");
  const panel = await screen.findByRole("region", { name: "Controles dit seizoen" });
  expect(within(panel).getByText("VBS-001")).toBeVisible();
  expect(await within(panel).findByRole("row", { name: /Sanne de Vries.*Leeg/ })).toBeVisible();

  await user.click(within(panel).getByRole("button", { name: "Sluit" }));
  await waitFor(() => expect(router.state.location.pathname).toBe("/drains"));
  expect(new URLSearchParams(router.state.location.search).get("search")).toBe("VBS");
  expect(screen.queryByRole("region", { name: "Controles dit seizoen" })).not.toBeInTheDocument();
  expect(screen.queryByTestId("drain-popup-stub")).not.toBeInTheDocument();
});

test("a drain without checks this season says so", async () => {
  fakeApi(coordinatorMeFixture);
  renderPortal("/drains/d2");
  const panel = await screen.findByRole("region", { name: "Controles dit seizoen" });
  expect(await within(panel).findByText("Nog geen controles dit seizoen.")).toBeVisible();
});
