import type { AppMap } from "@padvinder/contracts";
import {
  appMapDrainsFixture,
  appMapFixture,
  appMapRondjeNoord,
  appMapTransectsFixture,
  appMapTwoOrganizationsFixture,
  meFixture,
  twoOrganizationsMeFixture,
} from "@padvinder/contracts/fixtures";
import { createQueryClient, refetchAppMap } from "@padvinder/api-client";
import { mockFetch } from "@padvinder/api-client/testing";
import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, test, vi } from "vitest";
import { errorResponse, renderApp } from "../../testing/render-app";
import { stubCenter, stubListener } from "../../testing/map-view-stub";
import { startBounds } from "./map-data";

vi.mock("../../hooks/use-service-worker", () => ({
  useServiceWorker: () => ({ needRefresh: false, checking: false, applyUpdate: vi.fn() }),
}));
vi.mock("@padvinder/ui/map", async () =>
  (await import("../../testing/map-view-stub")).mapModuleWithStub(),
);

const mapLabel = "Kaart van putten en puttenroutes";
const viewKey = `padvinder.map-view.${meFixture.user.id}`;
const [drain1, drain2, , , , drain6] = appMapDrainsFixture;
const rondjeNoord = appMapTransectsFixture[0]!;

beforeEach(() => {
  localStorage.clear();
});

/** The lazy screen loads its module first, which takes a moment the first time. */
const findMap = () => screen.findByRole("region", { name: mapLabel }, { timeout: 5000 });

function withoutDrain(map: AppMap, id: string): AppMap {
  return {
    organizations: map.organizations.map((organization) => ({
      ...organization,
      drains: organization.drains.filter((drain) => drain.id !== id),
    })),
  };
}

test("the map shows every drain and the person's routes", async () => {
  mockFetch({ "/api/me": meFixture, "/api/map": appMapFixture });
  renderApp("/app/map");
  const map = await findMap();
  for (const drain of appMapDrainsFixture) {
    expect(within(map).getByRole("button", { name: `Put ${drain.id}` })).toBeInTheDocument();
  }
  for (const transect of appMapTransectsFixture) {
    expect(within(map).getByRole("button", { name: `Traject ${transect.id}` })).toBeInTheDocument();
  }
  // The title is for screen readers only; the map fills the screen.
  expect(screen.getByRole("heading", { level: 1, name: "Kaart" })).toHaveClass("sr-only");
  expect(screen.queryByText("Je werkgroepen hebben nog geen puttenroutes.")).toBeNull();
});

test("the map opens at the remembered view, else at the routes", async () => {
  mockFetch({ "/api/me": meFixture, "/api/map": appMapFixture });
  const first = renderApp("/app/map");
  expect(JSON.parse((await findMap()).dataset.view!)).toEqual({
    bounds: startBounds(appMapFixture),
    padding: 40,
  });
  first.unmount();

  localStorage.setItem(viewKey, JSON.stringify({ longitude: 5.175, latitude: 52.032, zoom: 15 }));
  renderApp("/app/map");
  expect(JSON.parse((await findMap()).dataset.view!)).toEqual({
    center: { longitude: 5.175, latitude: 52.032 },
    zoom: 15,
  });
});

test("a view far from every drain is not used", async () => {
  localStorage.setItem(viewKey, JSON.stringify({ longitude: 6.9, latitude: 52.2, zoom: 15 }));
  mockFetch({ "/api/me": meFixture, "/api/map": appMapFixture });
  renderApp("/app/map");
  expect(JSON.parse((await findMap()).dataset.view!)).toHaveProperty("bounds");
});

test("moving the map remembers its center and zoom for this account", async () => {
  mockFetch({ "/api/me": meFixture, "/api/map": appMapFixture });
  renderApp("/app/map");
  await findMap();
  const onMoveEnd = stubListener("moveend");
  expect(onMoveEnd).toBeDefined();
  act(() => onMoveEnd!());
  expect(JSON.parse(localStorage.getItem(viewKey)!)).toEqual({
    longitude: stubCenter.lng,
    latitude: stubCenter.lat,
    zoom: 16,
  });
});

test("a tap on a drain opens its sheet and adds a history entry; back closes it", async () => {
  mockFetch({ "/api/me": meFixture, "/api/map": appMapFixture });
  const { router } = renderApp("/app/map");
  const map = await findMap();
  expect(map).not.toHaveAttribute("data-bottom-inset");

  await userEvent.click(screen.getByRole("button", { name: `Put ${drain2!.id}` }));
  const sheet = await screen.findByRole("region", { name: "Put VBS-002" });
  expect(within(sheet).getByText("Esdoornlaan, bij 14")).toBeVisible();
  // One organization: the sheet does not name it.
  expect(within(sheet).queryByText("Paddentrek Voorbeeldstad")).toBeNull();
  expect(router.state.historyAction).toBe("PUSH");
  expect(router.state.location.search).toBe(`?drain=${drain2!.id}`);
  expect(map).toHaveAttribute("data-selected", `drain:${drain2!.id}`);
  expect(map).toHaveAttribute("data-bottom-inset");

  await act(() => router.navigate(-1));
  expect(screen.queryByRole("region", { name: "Put VBS-002" })).toBeNull();
  expect(router.state.location.search).toBe("");
  expect(map).not.toHaveAttribute("data-selected");
});

test("a route button in the drain sheet opens the route, replacing the entry", async () => {
  mockFetch({ "/api/me": meFixture, "/api/map": appMapFixture });
  const { router } = renderApp("/app/map");
  await findMap();
  await userEvent.click(screen.getByRole("button", { name: `Put ${drain2!.id}` }));
  const sheet = await screen.findByRole("region", { name: "Put VBS-002" });

  await userEvent.click(within(sheet).getByRole("button", { name: /Rondje Noord · Noord/ }));
  const routeSheet = await screen.findByRole("region", { name: "Rondje Noord" });
  expect(within(routeSheet).getByText("Puttenroute · Noord")).toBeVisible();
  expect(router.state.historyAction).toBe("REPLACE");
  expect(router.state.location.search).toBe(`?transect=${appMapRondjeNoord.id}`);

  // Back closes the route's sheet: the drain's entry was replaced, not kept.
  await act(() => router.navigate(-1));
  expect(screen.queryByRole("region", { name: "Rondje Noord" })).toBeNull();
  expect(router.state.location.search).toBe("");
});

test("a tap on a route opens its sheet", async () => {
  mockFetch({ "/api/me": meFixture, "/api/map": appMapFixture });
  renderApp("/app/map");
  await findMap();
  await userEvent.click(screen.getByRole("button", { name: `Traject ${rondjeNoord.id}` }));
  const sheet = await screen.findByRole("region", { name: "Rondje Noord" });
  expect(within(sheet).getByText("3 putten · 820 m")).toBeVisible();
});

test("a tap on empty map closes the sheet", async () => {
  mockFetch({ "/api/me": meFixture, "/api/map": appMapFixture });
  const { router } = renderApp("/app/map");
  await findMap();
  await userEvent.click(screen.getByRole("button", { name: `Put ${drain1!.id}` }));
  expect(await screen.findByRole("region", { name: "Put VBS-001" })).toBeVisible();

  await userEvent.click(screen.getByRole("button", { name: "Lege kaart" }));
  await waitFor(() => expect(screen.queryByRole("region", { name: "Put VBS-001" })).toBeNull());
  expect(router.state.location.search).toBe("");
});

test("the sheet's close button closes it", async () => {
  mockFetch({ "/api/me": meFixture, "/api/map": appMapFixture });
  const { router } = renderApp("/app/map");
  await findMap();
  await userEvent.click(screen.getByRole("button", { name: `Put ${drain1!.id}` }));
  const sheet = await screen.findByRole("region", { name: "Put VBS-001" });
  await userEvent.click(within(sheet).getByRole("button", { name: "Sluit" }));
  await waitFor(() => expect(screen.queryByRole("region", { name: "Put VBS-001" })).toBeNull());
  expect(router.state.location.search).toBe("");
});

test("a drain in the address opens its sheet", async () => {
  mockFetch({ "/api/me": meFixture, "/api/map": appMapFixture });
  renderApp(`/app/map?drain=${drain1!.id}`);
  expect(
    await screen.findByRole("region", { name: "Put VBS-001" }, { timeout: 5000 }),
  ).toBeVisible();
});

test("an unknown drain in the address opens nothing and is removed", async () => {
  mockFetch({ "/api/me": meFixture, "/api/map": appMapFixture });
  const { router } = renderApp("/app/map?drain=0192f3c0-0000-7000-8000-00000000ffff");
  const map = await findMap();
  await waitFor(() => expect(router.state.location.search).toBe(""));
  expect(router.state.historyAction).toBe("REPLACE");
  expect(screen.queryByRole("region", { name: /^Put / })).toBeNull();
  expect(map).not.toHaveAttribute("data-selected");
});

test("a sheet closes when its drain leaves the answer", async () => {
  mockFetch({ "/api/me": meFixture, "/api/map": appMapFixture });
  const { client, router } = renderApp("/app/map");
  await findMap();
  await userEvent.click(screen.getByRole("button", { name: `Put ${drain6!.id}` }));
  expect(await screen.findByRole("region", { name: "Put VBS-006" })).toBeVisible();

  mockFetch({ "/api/me": meFixture, "/api/map": withoutDrain(appMapFixture, drain6!.id) });
  await act(() => refetchAppMap(client));
  await waitFor(() => expect(screen.queryByRole("region", { name: "Put VBS-006" })).toBeNull());
  expect(router.state.location.search).toBe("");
  expect(screen.queryByRole("button", { name: `Put ${drain6!.id}` })).toBeNull();
});

test("no routes shows the bar; no drains shows the text and no map", async () => {
  const noRoutes: AppMap = {
    organizations: appMapFixture.organizations.map((organization) => ({
      ...organization,
      transects: [],
    })),
  };
  mockFetch({ "/api/me": meFixture, "/api/map": noRoutes });
  const first = renderApp("/app/map");
  await findMap();
  expect(screen.getByText("Je werkgroepen hebben nog geen puttenroutes.")).toBeVisible();
  first.unmount();

  mockFetch({ "/api/me": meFixture, "/api/map": { organizations: [] } });
  renderApp("/app/map");
  expect(await screen.findByText("Er staan nog geen putten op de kaart.")).toBeVisible();
  const heading = screen.getByRole("heading", { level: 1, name: "Kaart" });
  expect(heading).toBeVisible();
  expect(heading).not.toHaveClass("sr-only");
  expect(screen.queryByRole("region", { name: mapLabel })).toBeNull();
});

test("a failed load says so and retries", async () => {
  mockFetch({ "/api/me": meFixture, "/api/map": errorResponse(500, "internal_error") });
  const { client } = renderApp("/app/map");
  expect(
    await screen.findByText(
      "De putten kunnen nu niet laden. Probeer het later opnieuw.",
      {},
      {
        timeout: 5000,
      },
    ),
  ).toBeVisible();
  expect(screen.queryByRole("region", { name: mapLabel })).toBeNull();

  mockFetch({ "/api/me": meFixture, "/api/map": appMapFixture });
  await userEvent.click(screen.getByRole("button", { name: "Probeer opnieuw" }));
  const map = await findMap();

  // A later refetch that fails keeps the map that loaded.
  mockFetch({ "/api/me": meFixture, "/api/map": errorResponse(500, "internal_error") });
  await act(() => refetchAppMap(client));
  expect(map).toBeInTheDocument();
  expect(screen.queryByText(/kunnen nu niet laden/)).toBeNull();
});

test("two organizations name the organization in the sheet", async () => {
  mockFetch({ "/api/me": meFixture, "/api/map": appMapTwoOrganizationsFixture });
  renderApp("/app/map");
  await findMap();
  await userEvent.click(screen.getByRole("button", { name: `Put ${drain1!.id}` }));
  const sheet = await screen.findByRole("region", { name: "Put VBS-001" });
  expect(within(sheet).getByText("Paddentrek Voorbeeldstad")).toBeVisible();

  await userEvent.click(screen.getByRole("button", { name: `Traject ${rondjeNoord.id}` }));
  const routeSheet = await screen.findByRole("region", { name: "Rondje Noord" });
  expect(within(routeSheet).getByText("Paddentrek Voorbeeldstad")).toBeVisible();
});

test("the Kaart tab never asks for a passkey", async () => {
  // An organization admin without a confirmation in this session.
  expect(twoOrganizationsMeFixture.organizationAdminOf.length).toBeGreaterThan(0);
  expect(twoOrganizationsMeFixture.adminConfirmedUntil).toBeNull();
  const { calls } = mockFetch({ "/api/me": twoOrganizationsMeFixture, "/api/map": appMapFixture });
  renderApp("/app/map", createQueryClient());
  await findMap();
  await userEvent.click(screen.getByRole("button", { name: `Put ${drain1!.id}` }));
  expect(await screen.findByRole("region", { name: "Put VBS-001" })).toBeVisible();
  expect(calls).toContain("/api/map");
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(screen.queryByText("Bevestig dat jij het bent")).toBeNull();
});
