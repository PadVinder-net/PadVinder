import { mockFetch } from "@padvinder/api-client/testing";
import type {
  DrainMapResponse,
  MeResponse,
  TransectListResponse,
  TransectMapItem,
  TransectMapResponse,
} from "@padvinder/contracts";
import { coordinatorMeFixture, organizationsFixture } from "@padvinder/contracts/fixtures";
import { dismissAllToasts } from "@padvinder/ui";
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeAll, expect, test, vi } from "vitest";
import { stubEaseTo } from "../testing/map-view-stub";
import { renderPortal } from "../testing/render-portal";
import { answerRequests } from "../testing/requests";

vi.mock("@padvinder/ui/map", async () =>
  (await import("../testing/map-view-stub")).mapModuleWithStub(),
);

vi.mock("@simplewebauthn/browser", () => ({
  browserSupportsWebAuthn: vi.fn(() => true),
  startAuthentication: vi.fn(),
  startRegistration: vi.fn(),
}));

beforeAll(() => {
  Element.prototype.hasPointerCapture ??= () => false;
  Element.prototype.releasePointerCapture ??= () => {};
  Element.prototype.scrollIntoView ??= () => {};
});
afterEach(() => {
  dismissAllToasts();
  stubEaseTo.mockClear();
});

const organizationId = coordinatorMeFixture.memberships[0]!.workingGroup.organization.id;

function transect(
  id: string,
  name: string,
  group: { id: string; name: string },
  active = true,
): TransectMapItem {
  return {
    id,
    name,
    kind: "drain",
    color: "#1f77b4",
    active,
    workingGroup: group,
    drainCount: 4,
    lengthM: 850,
    checkStatus: { status: "due", decidingAttemptAt: null },
    runningRounds: [],
    line: {
      type: "LineString",
      coordinates: [
        [5.17, 52.03],
        [5.18, 52.04],
      ],
    },
  };
}

const noord = { id: "g1", name: "Noord" };
const zuid = { id: "g2", name: "Zuid" };
const t1 = transect("t1", "Rondje Noord", noord);
const t2 = transect("t2", "Stationsroute", zuid, false);

/** A fake transects API; the URLs it was asked are kept. */
function fakeApi(me: MeResponse, { pages = false }: { pages?: boolean } = {}) {
  mockFetch({ "/api/me": me, "/api/organizations": { organizations: organizationsFixture } });
  const urls: URL[] = [];
  answerRequests(
    (url) => /^\/api\/organizations\/[^/]+\/(transects(\/map)?|drains\/map)$/.test(url.pathname),
    (url) => {
      urls.push(url);
      if (url.pathname.endsWith("/drains/map")) {
        const body: DrainMapResponse = {
          drains: [
            {
              id: "d1",
              municipalId: "VBS-001",
              street: null,
              houseNumber: null,
              longitude: 5.17,
              latitude: 52.03,
              farFromStreet: false,
              transectColor: null,
              checkStatus: {
                status: "due",
                lastCheckedAt: null,
                lastAttempt: null,
                failedThreeTimes: false,
              },
            },
          ],
        };
        return Response.json(body);
      }
      const search = url.searchParams.get("search");
      const group = url.searchParams.get("workingGroupId");
      const matching = [t1, t2].filter(
        (candidate) =>
          (!search || candidate.name.includes(search)) &&
          (!group || candidate.workingGroup.id === group),
      );
      if (url.pathname.endsWith("/map")) {
        const body: TransectMapResponse = { transects: matching };
        return Response.json(body);
      }
      const second = url.searchParams.get("cursor") === "next";
      const slice = pages ? (second ? matching.slice(1) : matching.slice(0, 1)) : matching;
      const body: TransectListResponse = {
        transects: slice.map(({ line: _line, ...summary }) => summary),
        nextCursor: pages && !second ? "next" : null,
        matchingCount: matching.length,
      };
      return Response.json(body);
    },
  );
  return urls;
}

test("a coordinator sees the list with Nieuw traject; an inactive transect is grey", async () => {
  fakeApi(coordinatorMeFixture);
  renderPortal("/transects");
  expect(await screen.findByRole("row", { name: /Rondje Noord/ })).toBeInTheDocument();
  expect(screen.getByRole("heading", { level: 1, name: "Trajecten" })).toBeInTheDocument();
  expect(screen.getByText("2 trajecten")).toBeInTheDocument();
  expect(screen.getByRole("link", { name: "Nieuw traject" })).toHaveAttribute(
    "href",
    `/transects/new?organization=${organizationId}`,
  );
  expect(screen.getByRole("columnheader", { name: "Status" })).toBeInTheDocument();
  expect(screen.getByRole("row", { name: /Rondje Noord.*Aan de beurt/ })).toBeInTheDocument();
  expect(screen.getByRole("row", { name: /Stationsroute/ })).toHaveClass("text-muted-foreground");
  expect(screen.getByRole("row", { name: /Rondje Noord/ })).not.toHaveClass(
    "text-muted-foreground",
  );
  expect(await screen.findByRole("button", { name: "Traject t1" })).toBeInTheDocument();
  const map = screen.getByTestId("map-view-stub");
  expect(map).toHaveAttribute("aria-label", "Kaart van de trajecten");
  expect(map).toHaveAttribute("data-drains-muted", "1");
  expect(screen.getByRole("button", { name: "Put d1" })).toBeInTheDocument();
});

test("search and working group go into the address and to the server", async () => {
  const urls = fakeApi(coordinatorMeFixture);
  const user = userEvent.setup();
  const { router } = renderPortal("/transects");
  await screen.findByRole("row", { name: /Rondje Noord/ });
  await user.type(screen.getByRole("searchbox", { name: "Zoek op naam" }), "Rondje");
  await waitFor(() =>
    expect(new URLSearchParams(router.state.location.search).get("search")).toBe("Rondje"),
  );
  await waitFor(() =>
    expect(
      urls.some(
        (url) => url.pathname.endsWith("/transects") && url.searchParams.get("search") === "Rondje",
      ),
    ).toBe(true),
  );
  expect(screen.queryByRole("row", { name: /Stationsroute/ })).not.toBeInTheDocument();

  await user.click(screen.getByRole("combobox", { name: "Werkgroep" }));
  await user.click(await screen.findByRole("option", { name: "Zuid" }));
  await waitFor(() =>
    expect(new URLSearchParams(router.state.location.search).get("workingGroup")).toBe("g2"),
  );
  await waitFor(() =>
    expect(
      urls.some(
        (url) =>
          url.pathname.endsWith("/transects/map") &&
          url.searchParams.get("workingGroupId") === "g2",
      ),
    ).toBe(true),
  );
  expect(await screen.findByText("Geen trajecten gevonden.")).toBeInTheDocument();
});

test("a click on a row or on a line opens the transect", async () => {
  fakeApi(coordinatorMeFixture);
  const user = userEvent.setup();
  const { router } = renderPortal("/transects");
  await user.click(await screen.findByRole("row", { name: /Rondje Noord/ }));
  await waitFor(() => expect(router.state.location.pathname).toBe("/transects/t1/rounds"));

  await router.navigate("/transects");
  await user.click(await screen.findByRole("button", { name: "Traject t2" }));
  await waitFor(() => expect(router.state.location.pathname).toBe("/transects/t2/rounds"));
});

test("hovering a row accents its line, and hovering the line accents the row", async () => {
  fakeApi(coordinatorMeFixture);
  const user = userEvent.setup();
  renderPortal("/transects");
  const row = await screen.findByRole("row", { name: /Rondje Noord/ });
  await screen.findByRole("button", { name: "Traject t1" });
  await user.hover(row);
  expect(screen.getByTestId("map-view-stub")).toHaveAttribute("data-hovered", "transect:t1");
  await user.unhover(row);
  await user.hover(screen.getByRole("button", { name: "Traject t2" }));
  expect(screen.getByRole("row", { name: /Stationsroute/ })).toHaveAttribute(
    "data-hovered",
    "true",
  );
});

test("Toon meer trajecten loads the next page", async () => {
  fakeApi(coordinatorMeFixture, { pages: true });
  const user = userEvent.setup();
  renderPortal("/transects");
  await screen.findByRole("row", { name: /Rondje Noord/ });
  expect(screen.queryByRole("row", { name: /Stationsroute/ })).not.toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: "Toon meer trajecten" }));
  expect(await screen.findByRole("row", { name: /Stationsroute/ })).toBeInTheDocument();
});
