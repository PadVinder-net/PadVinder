import { seasonOf, type AppMap } from "@padvinder/contracts";
import {
  appMapDrainsFixture,
  appMapFixture,
  appMapOwnCheck,
  appMapRondjeNoord,
  appMapTransectsFixture,
  appMapTwoOrganizationsFixture,
  meFixture,
  twoOrganizationsMeFixture,
} from "@padvinder/contracts/fixtures";
import { createQueryClient, getAppMapQueryKey, refetchAppMap } from "@padvinder/api-client";
import { createTestQueryClient, mockFetch } from "@padvinder/api-client/testing";
import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { forgetMapSelection } from "./use-map-selection";
import { errorResponse, renderApp } from "../../testing/render-app";
import { stubCenter, stubEaseTo, stubListener } from "../../testing/map-view-stub";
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

type Success = (position: GeolocationPosition) => void;
type Failure = (error: GeolocationPositionError) => void;

let onPosition: Success;
let onError: Failure;
let watchPosition: ReturnType<typeof vi.fn>;
let clearWatch: ReturnType<typeof vi.fn>;

const fix = (longitude: number, latitude: number, accuracy: number) =>
  ({ coords: { longitude, latitude, accuracy } }) as GeolocationPosition;
const failure = (code: number) => ({ code }) as GeolocationPositionError;

beforeEach(() => {
  localStorage.clear();
  forgetMapSelection();
  stubEaseTo.mockClear();
  watchPosition = vi.fn((success: Success, error: Failure) => {
    onPosition = success;
    onError = error;
    return 7;
  });
  clearWatch = vi.fn();
  Object.defineProperty(navigator, "geolocation", {
    value: { watchPosition, clearWatch },
    configurable: true,
  });
});

afterEach(() => {
  Reflect.deleteProperty(navigator, "geolocation");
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

function withoutTransect(map: AppMap, id: string): AppMap {
  return {
    organizations: map.organizations.map((organization) => ({
      ...organization,
      transects: organization.transects.filter((transect) => transect.id !== id),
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

test("a route in the address that only the fresh answer holds opens, and keeps its ID", async () => {
  // The cached answer is from before the route was made; the refetch on opening the tab has it.
  const client = createTestQueryClient();
  client.setQueryData(getAppMapQueryKey(), withoutTransect(appMapFixture, rondjeNoord.id));
  mockFetch({ "/api/me": meFixture, "/api/map": appMapFixture });
  const { router } = renderApp(`/app/map?transect=${rondjeNoord.id}`, client);
  expect(
    await screen.findByRole("region", { name: "Rondje Noord" }, { timeout: 5000 }),
  ).toBeVisible();
  expect(router.state.location.search).toBe(`?transect=${rondjeNoord.id}`);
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

const introKey = "padvinder.location-intro-shown";
const locationButton = () => screen.getByRole("button", { name: "Mijn locatie" });
const intro = () => screen.queryByRole("region", { name: "Mijn locatie" });
const deniedText =
  "PadVinder mag je locatie niet gebruiken. Zet locatie aan voor PadVinder in de instellingen van je telefoon.";
const unavailableText = "Je locatie is nu niet te vinden. Probeer het later opnieuw.";

test("the first tap shows the intro; Toon mijn locatie asks and centers once", async () => {
  mockFetch({ "/api/me": meFixture, "/api/map": appMapFixture });
  const { router } = renderApp("/app/map");
  const map = await findMap();
  expect(map).toHaveAttribute("data-location", "none");
  expect(locationButton()).toHaveAttribute("aria-pressed", "false");

  // The intro takes the sheet's place: an open drain's sheet closes.
  await userEvent.click(screen.getByRole("button", { name: `Put ${drain1!.id}` }));
  expect(await screen.findByRole("region", { name: "Put VBS-001" })).toBeVisible();
  await userEvent.click(locationButton());
  expect(intro()).toBeVisible();
  await waitFor(() => expect(router.state.location.search).toBe(""));
  expect(screen.queryByRole("region", { name: "Put VBS-001" })).toBeNull();
  expect(map).toHaveAttribute("data-bottom-inset");
  expect(watchPosition).not.toHaveBeenCalled();

  await userEvent.click(screen.getByRole("button", { name: "Toon mijn locatie" }));
  expect(intro()).toBeNull();
  expect(localStorage.getItem(introKey)).toBe("1");
  expect(watchPosition).toHaveBeenCalledTimes(1);
  expect(locationButton()).toHaveAttribute("aria-busy", "true");

  act(() => onPosition(fix(5.1752, 52.0333, 12)));
  expect(map).toHaveAttribute("data-location", "shown");
  expect(locationButton()).toHaveAttribute("aria-pressed", "true");
  expect(stubEaseTo).toHaveBeenCalledTimes(1);
  expect(stubEaseTo).toHaveBeenCalledWith({ center: { lng: 5.1752, lat: 52.0333 }, zoom: 16 });

  // Later positions move only the dot.
  act(() => onPosition(fix(5.1761, 52.034, 10)));
  expect(map).toHaveAttribute("data-location", "shown");
  expect(stubEaseTo).toHaveBeenCalledTimes(1);
});

test("Niet nu closes the intro and asks nothing; the next tap asks without the intro", async () => {
  mockFetch({ "/api/me": meFixture, "/api/map": appMapFixture });
  renderApp("/app/map");
  await findMap();
  await userEvent.click(locationButton());
  await userEvent.click(screen.getByRole("button", { name: "Niet nu" }));
  expect(intro()).toBeNull();
  expect(watchPosition).not.toHaveBeenCalled();
  expect(localStorage.getItem(introKey)).toBe("1");

  await userEvent.click(locationButton());
  expect(intro()).toBeNull();
  expect(watchPosition).toHaveBeenCalledTimes(1);
});

test("a refusal shows its message; the next tap asks again", async () => {
  localStorage.setItem(introKey, "1");
  mockFetch({ "/api/me": meFixture, "/api/map": appMapFixture });
  renderApp("/app/map");
  const map = await findMap();
  await userEvent.click(locationButton());
  expect(watchPosition).toHaveBeenCalledTimes(1);

  act(() => onError(failure(1)));
  expect(screen.getByRole("status")).toHaveTextContent(deniedText);
  expect(locationButton()).toHaveAttribute("aria-pressed", "false");
  expect(locationButton()).toHaveAttribute("aria-busy", "false");
  expect(map).toHaveAttribute("data-location", "none");

  await userEvent.click(locationButton());
  expect(screen.queryByText(deniedText)).toBeNull();
  expect(watchPosition).toHaveBeenCalledTimes(2);
  expect(locationButton()).toHaveAttribute("aria-busy", "true");
});

test("no position shows its message", async () => {
  localStorage.setItem(introKey, "1");
  mockFetch({ "/api/me": meFixture, "/api/map": appMapFixture });
  renderApp("/app/map");
  await findMap();
  await userEvent.click(locationButton());
  act(() => onError(failure(2)));
  const notice = screen.getByRole("status");
  expect(notice).toHaveTextContent(unavailableText);
  expect(locationButton()).toHaveAttribute("aria-pressed", "false");

  // Its cross closes it without asking again.
  await userEvent.click(within(notice).getByRole("button", { name: "Sluit" }));
  expect(screen.queryByText(unavailableText)).toBeNull();
  expect(watchPosition).toHaveBeenCalledTimes(1);
});

test("the location message sits above the compass", async () => {
  localStorage.setItem(introKey, "1");
  mockFetch({ "/api/me": meFixture, "/api/map": appMapFixture });
  renderApp("/app/map");
  await findMap();
  await userEvent.click(locationButton());
  act(() => onError(failure(2)));
  const wrapper = screen.getByRole("status").parentElement!;
  // From the map's bottom: the attribution (20 px), MapLibre's margin (10), Mijn locatie (44),
  // the gap (8) and the compass (44) end at 126 px; the bar starts above that.
  expect(parseFloat(wrapper.style.bottom)).toBeGreaterThanOrEqual(126 + 10);
});

test("a tap while showing brings the dot back to the middle", async () => {
  localStorage.setItem(introKey, "1");
  mockFetch({ "/api/me": meFixture, "/api/map": appMapFixture });
  renderApp("/app/map");
  await findMap();
  await userEvent.click(locationButton());
  act(() => onPosition(fix(5.1752, 52.0333, 12)));
  act(() => onPosition(fix(5.177, 52.035, 8)));
  stubEaseTo.mockClear();

  await userEvent.click(locationButton());
  expect(stubEaseTo).toHaveBeenCalledTimes(1);
  expect(stubEaseTo).toHaveBeenCalledWith({ center: { lng: 5.177, lat: 52.035 } });
  expect(watchPosition).toHaveBeenCalledTimes(1);
  expect(intro()).toBeNull();
});

test("leaving the tab removes the dot", async () => {
  localStorage.setItem(introKey, "1");
  mockFetch({ "/api/me": meFixture, "/api/map": appMapFixture });
  const { router } = renderApp("/app/map");
  await findMap();
  await userEvent.click(locationButton());
  act(() => onPosition(fix(5.1752, 52.0333, 12)));
  expect(screen.getByRole("region", { name: mapLabel })).toHaveAttribute("data-location", "shown");

  await act(() => router.navigate("/more"));
  await waitFor(() => expect(screen.queryByRole("region", { name: mapLabel })).toBeNull());
  expect(clearWatch).toHaveBeenCalledWith(7);

  await act(() => router.navigate("/map"));
  const map = await findMap();
  // The first fix marked location as allowed, so the tab asks again by itself; no dot until a fix.
  expect(map).toHaveAttribute("data-location", "none");
  await waitFor(() => expect(watchPosition).toHaveBeenCalledTimes(2));
});

test("storage that throws shows the intro on every tap that starts asking, never while the dot shows or waits", async () => {
  mockFetch({ "/api/me": meFixture, "/api/map": appMapFixture });
  renderApp("/app/map");
  await findMap();
  const getItem = vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
    throw new Error("blocked");
  });
  const setItem = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
    throw new Error("blocked");
  });
  try {
    await userEvent.click(locationButton());
    await userEvent.click(screen.getByRole("button", { name: "Toon mijn locatie" }));
    expect(watchPosition).toHaveBeenCalledTimes(1);

    // Waiting: a tap opens no intro and asks no second time.
    await userEvent.click(locationButton());
    expect(intro()).toBeNull();
    expect(watchPosition).toHaveBeenCalledTimes(1);

    act(() => onPosition(fix(5.1752, 52.0333, 12)));
    stubEaseTo.mockClear();

    // Showing: a tap moves the map to the dot, without the intro.
    await userEvent.click(locationButton());
    expect(intro()).toBeNull();
    expect(stubEaseTo).toHaveBeenCalledTimes(1);
    expect(stubEaseTo).toHaveBeenCalledWith({ center: { lng: 5.1752, lat: 52.0333 } });
    expect(watchPosition).toHaveBeenCalledTimes(1);

    // Refused: the next tap starts asking again, so the intro shows again.
    act(() => onError(failure(1)));
    await userEvent.click(locationButton());
    expect(intro()).toBeVisible();
    await userEvent.click(screen.getByRole("button", { name: "Niet nu" }));
    expect(intro()).toBeNull();
    expect(watchPosition).toHaveBeenCalledTimes(1);
  } finally {
    getItem.mockRestore();
    setItem.mockRestore();
  }
});

test("with location allowed before, the watch starts on mount without the intro", async () => {
  localStorage.setItem("padvinder.location-allowed", "1");
  mockFetch({ "/api/me": meFixture, "/api/map": appMapFixture });
  renderApp("/app/map");
  const map = await findMap();
  await waitFor(() => expect(watchPosition).toHaveBeenCalledTimes(1));
  act(() => onPosition(fix(6.9, 52.2, 9)));
  await waitFor(() => expect(map).toHaveAttribute("data-location", "shown"));
  expect(intro()).toBeNull();
});

test("without the key the watch does not start on mount", async () => {
  mockFetch({ "/api/me": meFixture, "/api/map": appMapFixture });
  renderApp("/app/map");
  await findMap();
  expect(watchPosition).not.toHaveBeenCalled();
});

test("with location allowed, the watch starts again when the page becomes visible", async () => {
  localStorage.setItem("padvinder.location-allowed", "1");
  mockFetch({ "/api/me": meFixture, "/api/map": appMapFixture });
  renderApp("/app/map");
  await findMap();
  await waitFor(() => expect(watchPosition).toHaveBeenCalledTimes(1));
  const setVisibility = (state: "hidden" | "visible") => {
    Object.defineProperty(document, "visibilityState", { value: state, configurable: true });
    act(() => {
      document.dispatchEvent(new Event("visibilitychange"));
    });
  };
  try {
    setVisibility("hidden");
    expect(clearWatch).toHaveBeenCalledWith(7);
    setVisibility("visible");
    await waitFor(() => expect(watchPosition).toHaveBeenCalledTimes(2));
  } finally {
    Object.defineProperty(document, "visibilityState", { value: "visible", configurable: true });
  }
});

const clearedMe = {
  ...meFixture,
  safetyClearance: { season: seasonOf(new Date()), passedAt: new Date().toISOString() },
};

test("Controleer in a drain sheet opens the check of that drain", async () => {
  mockFetch({ "/api/me": clearedMe, "/api/map": appMapFixture });
  const { router } = renderApp("/app/map");
  await findMap();
  await userEvent.click(screen.getByRole("button", { name: `Put ${drain1!.id}` }));
  const sheet = await screen.findByRole("region", { name: "Put VBS-001" });
  await userEvent.click(within(sheet).getByRole("button", { name: "Controleer" }));
  await waitFor(() => expect(router.state.location.pathname).toBe(`/app/check/${drain1!.id}`));
});

test("without a clearance Controleer shows the safety test sheet first", async () => {
  mockFetch({ "/api/me": meFixture, "/api/map": appMapFixture });
  const { router } = renderApp("/app/map");
  await findMap();
  await userEvent.click(screen.getByRole("button", { name: `Put ${drain1!.id}` }));
  const sheet = await screen.findByRole("region", { name: "Put VBS-001" });
  await userEvent.click(within(sheet).getByRole("button", { name: "Controleer" }));
  expect(await screen.findByText(/Doe eerst de veiligheidstoets/)).toBeVisible();
  expect(router.state.location.pathname).toBe("/app/map");
});

test("the pencil of the person's own check opens the edit screen", async () => {
  const map: AppMap = {
    organizations: appMapFixture.organizations.map((organization) => ({
      ...organization,
      drains: organization.drains.map((drain) =>
        drain.id === drain1!.id ? { ...drain, ownChecks: [appMapOwnCheck] } : drain,
      ),
    })),
  };
  mockFetch({ "/api/me": clearedMe, "/api/map": map });
  const { router } = renderApp("/app/map");
  await findMap();
  await userEvent.click(screen.getByRole("button", { name: `Put ${drain1!.id}` }));
  const sheet = await screen.findByRole("region", { name: "Put VBS-001" });
  await userEvent.click(
    within(sheet).getByRole("button", { name: "Wijzig je controle van put VBS-001" }),
  );
  await waitFor(() =>
    expect(router.state.location.pathname).toBe(`/app/checks/${appMapOwnCheck.id}/edit`),
  );
});
