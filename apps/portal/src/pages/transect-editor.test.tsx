import { createQueryClient } from "@padvinder/api-client";
import { mockFetch } from "@padvinder/api-client/testing";
import type { MeResponse, Transect } from "@padvinder/contracts";
import {
  coordinatorMeFixture,
  managedWorkingGroupsFixture,
  meFixture,
} from "@padvinder/contracts/fixtures";
import {
  apiErrorMessage,
  transectDrainsNotAlongMessage,
  transectNameTakenMessage,
  transectTooLongMessage,
} from "@padvinder/ui";
import type { MapPosition } from "@padvinder/ui/map";
import { startAuthentication } from "@simplewebauthn/browser";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent, { type UserEvent } from "@testing-library/user-event";
import { beforeAll, expect, test, vi } from "vitest";
import { refuseNextClick } from "../testing/fake-route-editor";
import { setNextMapClick } from "../testing/map-view-stub";
import { renderPortal } from "../testing/render-portal";
import {
  answerRequests,
  errorResponse,
  holdRequests,
  recordRequests,
  requestsTo,
} from "../testing/requests";
import {
  DRAINS,
  drainMapPoints,
  northGroup,
  organizationId,
  POINTS,
  streetNetworkFixture,
  transectDrain,
  transectFixture,
} from "../testing/transect-fixtures";

vi.mock("@padvinder/ui/map", async () => {
  const module = await (await import("../testing/map-view-stub")).mapModuleWithStub();
  const { useFakeRouteEditor } = await import("../testing/fake-route-editor");
  return { ...module, useRouteEditor: useFakeRouteEditor };
});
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

const saved = transectFixture();
const transectPath = `/api/transects/${saved.id}`;
const createPath = `/api/organizations/${organizationId}/transects`;
const at = (p: MapPosition) => [p.longitude, p.latitude];

function api({
  me = coordinatorMeFixture,
  transect = saved,
  routes = {},
}: { me?: MeResponse; transect?: Transect | Response; routes?: Record<string, unknown> } = {}) {
  mockFetch({
    "/api/me": me,
    "/api/managed-working-groups": { workingGroups: managedWorkingGroupsFixture },
    [transectPath]: transect,
    [`/api/organizations/${organizationId}/transects/map`]: { transects: [] },
    [`/api/organizations/${organizationId}/drains/map`]: { drains: drainMapPoints },
    "/api/street-network": streetNetworkFixture,
    ...routes,
  });
  return recordRequests();
}

/** Waits until the street network is there, so clicks on the map count. */
async function editorReady() {
  const map = await screen.findByRole("region", { name: "Kaart van het traject" });
  await waitFor(() =>
    expect(map.querySelector("[data-route-editor]")).toHaveAttribute("data-route-editor", "ready"),
  );
  return map;
}

async function clickMap(user: UserEvent, point: MapPosition) {
  setNextMapClick(point);
  await user.click(screen.getByRole("button", { name: "Klik op de kaart" }));
}

const onTransectList = (n: number) =>
  screen.getByRole("list", {
    name: `Putten op dit traject (${n}), in loopvolgorde`,
  });

const listedIds = (list: HTMLElement) =>
  within(list)
    .getAllByRole("listitem")
    .map((item) => item.querySelector("strong")?.textContent);

test("a new transect: the title, the checked and disabled Puttenroute, the switch on, and two clicks make a line with its drains", async () => {
  api();
  const user = userEvent.setup();
  renderPortal(`/transects/new?organization=${organizationId}`);
  expect(await screen.findByRole("heading", { level: 1, name: "Nieuw traject" })).toBeVisible();
  const breadcrumb = screen.getByRole("navigation", { name: "Kruimelpad" });
  expect(within(breadcrumb).getByRole("link", { name: "Trajecten" })).toHaveAttribute(
    "href",
    `/transects?organization=${organizationId}`,
  );
  expect(within(breadcrumb).getByText("Nieuw traject")).toHaveAttribute("aria-current", "page");
  const kind = screen.getByRole("checkbox", { name: "Puttenroute" });
  expect(kind).toBeChecked();
  expect(kind).toBeDisabled();
  expect(screen.getByRole("switch", { name: "Actief" })).toBeChecked();
  expect(screen.getByText("Puttenroute · Noord · 0 putten · 0 m")).toBeVisible();

  const map = await editorReady();
  await clickMap(user, POINTS.A);
  await clickMap(user, POINTS.B);
  expect(map).toHaveAttribute("data-waypoints", "2");
  expect(listedIds(onTransectList(1))).toEqual(["VBS-001"]);
  expect(map).toHaveAttribute("data-drains-numbered", "1");
  expect(map).toHaveAttribute("data-drains-muted", "2");
  expect(screen.getByText(/^Puttenroute · Noord · 1 put · /)).toBeVisible();
  expect(screen.getByRole("button", { name: "Traject new" })).toBeInTheDocument();
});

test("Bewaar sends the route once and opens the saved transect with a toast", async () => {
  const created = transectFixture({ name: "Rondje Oost" });
  const requests = api({ routes: { [`POST ${createPath}`]: created, [transectPath]: created } });
  const user = userEvent.setup();
  const { router } = renderPortal(`/transects/new?organization=${organizationId}`);
  await editorReady();
  await user.type(screen.getByLabelText("Naam"), "Rondje Oost");
  await clickMap(user, POINTS.A);
  await clickMap(user, POINTS.B);
  await user.click(screen.getByRole("button", { name: "Bewaar" }));

  expect(await screen.findByText("Traject Rondje Oost is bewaard.")).toBeVisible();
  await waitFor(() =>
    expect(router.state.location.pathname).toBe(`/transects/${created.id}/drains`),
  );
  expect(requestsTo(requests, "POST", createPath).map((request) => request.body)).toEqual([
    {
      workingGroupId: northGroup.id,
      name: "Rondje Oost",
      kind: "drain",
      active: true,
      route: {
        waypoints: { type: "MultiPoint", coordinates: [at(POINTS.A), at(POINTS.B)] },
        line: { type: "LineString", coordinates: [at(POINTS.A), at(POINTS.B)] },
        drainIds: [DRAINS.d1.id],
      },
    },
  ]);
});

test("a double click on Bewaar sends one request", async () => {
  const created = transectFixture({ name: "Rondje Oost" });
  const requests = api({ routes: { [`POST ${createPath}`]: created, [transectPath]: created } });
  const release = holdRequests((request) => request.method === "POST");
  const user = userEvent.setup();
  renderPortal(`/transects/new?organization=${organizationId}`);
  await editorReady();
  await user.type(screen.getByLabelText("Naam"), "Rondje Oost");
  await clickMap(user, POINTS.A);
  await clickMap(user, POINTS.B);
  await user.dblClick(screen.getByRole("button", { name: "Bewaar" }));
  expect(screen.getByRole("button", { name: "Bewaar" })).toBeDisabled();
  release();
  expect(await screen.findByText("Traject Rondje Oost is bewaard.")).toBeVisible();
  expect(requestsTo(requests, "POST", createPath)).toHaveLength(1);
});

test("editing sends updatedAt and leaves out an unchanged route", async () => {
  const requests = api({ routes: { [`PATCH ${transectPath}`]: saved } });
  const user = userEvent.setup();
  const { router } = renderPortal(`/transects/${saved.id}/edit`);
  expect(await screen.findByRole("heading", { level: 1, name: "Rondje Noord" })).toBeVisible();
  await editorReady();
  expect(screen.queryByRole("link", { name: "Wijzig" })).toBeNull();
  const breadcrumb = screen.getByRole("navigation", { name: "Kruimelpad" });
  expect(
    within(breadcrumb)
      .getAllByRole("link")
      .map((link) => [link.textContent, link.getAttribute("href")]),
  ).toEqual([
    ["Trajecten", `/transects?organization=${saved.organizationId}`],
    ["Rondje Noord", `/transects/${saved.id}`],
  ]);
  expect(within(breadcrumb).getByText("Wijzig")).toHaveAttribute("aria-current", "page");
  expect(listedIds(onTransectList(1))).toEqual(["VBS-001"]);
  await user.click(screen.getByRole("switch", { name: "Actief" }));
  await user.click(screen.getByRole("button", { name: "Bewaar" }));
  await waitFor(() => expect(router.state.location.pathname).toBe(`/transects/${saved.id}/drains`));
  expect(requestsTo(requests, "PATCH", transectPath).map((request) => request.body)).toEqual([
    {
      updatedAt: saved.updatedAt,
      name: "Rondje Noord",
      workingGroupId: northGroup.id,
      active: false,
    },
  ]);
});

test("editing with a longer line sends the route with the drains it now passes", async () => {
  const requests = api({ routes: { [`PATCH ${transectPath}`]: saved } });
  const user = userEvent.setup();
  renderPortal(`/transects/${saved.id}/edit`);
  await editorReady();
  await clickMap(user, POINTS.C);
  expect(listedIds(onTransectList(2))).toEqual(["VBS-001", "VBS-002"]);
  await user.click(screen.getByRole("button", { name: "Bewaar" }));
  await waitFor(() => expect(requestsTo(requests, "PATCH", transectPath)).toHaveLength(1));
  expect(requestsTo(requests, "PATCH", transectPath)[0]!.body).toMatchObject({
    updatedAt: saved.updatedAt,
    route: {
      waypoints: { coordinates: [at(POINTS.A), at(POINTS.B), at(POINTS.C)] },
      line: { coordinates: [at(POINTS.A), at(POINTS.B), at(POINTS.C)] },
      drainIds: [DRAINS.d1.id, DRAINS.d2.id],
    },
  });
});

test("Ongedaan maken takes off the drains of that leg, and a drain taken off with ✕ stays off", async () => {
  api();
  const user = userEvent.setup();
  renderPortal(`/transects/${saved.id}/edit`);
  await editorReady();
  await clickMap(user, POINTS.C);
  expect(listedIds(onTransectList(2))).toEqual(["VBS-001", "VBS-002"]);
  await user.click(screen.getByRole("button", { name: "Haal VBS-001 van het traject" }));
  expect(listedIds(onTransectList(1))).toEqual(["VBS-002"]);
  const along = screen.getByRole("list", { name: "Langs dit traject, niet erop (1)" });
  expect(listedIds(along)).toEqual(["VBS-001"]);

  await user.click(screen.getByRole("button", { name: "Ongedaan maken" }));
  expect(screen.queryByRole("list", { name: /Putten op dit traject/ })).toBeNull();
  expect(listedIds(screen.getByRole("list", { name: "Langs dit traject, niet erop (1)" }))).toEqual(
    ["VBS-001"],
  );
  await user.click(screen.getByRole("button", { name: "Voeg VBS-001 toe" }));
  expect(listedIds(onTransectList(1))).toEqual(["VBS-001"]);
});

test("a name taken in the group shows under Naam", async () => {
  api({
    routes: {
      [`POST ${createPath}`]: errorResponse(409, "name_taken", [{ path: "name", message: "x" }]),
    },
  });
  const user = userEvent.setup();
  renderPortal(`/transects/new?organization=${organizationId}`);
  await editorReady();
  await user.type(screen.getByLabelText("Naam"), "Rondje Noord");
  await clickMap(user, POINTS.A);
  await clickMap(user, POINTS.B);
  await user.click(screen.getByRole("button", { name: "Bewaar" }));
  expect(await screen.findByText(transectNameTakenMessage)).toBeVisible();
  expect(screen.getByLabelText("Naam")).toHaveAttribute("aria-invalid", "true");
  // The drawing stays.
  expect(listedIds(onTransectList(1))).toEqual(["VBS-001"]);
});

test("someone else's save shows the conflict with Laad opnieuw, and keeps the drawing until then", async () => {
  const newer = transectFixture({
    name: "Rondje Noord-West",
    updatedAt: "2026-12-01T11:00:00.000000+00:00",
  });
  let current: Transect = saved;
  api({ routes: { [`PATCH ${transectPath}`]: errorResponse(409, "transect_changed") } });
  answerRequests(
    (url, request) => url.pathname === transectPath && request.method === "GET",
    () => Response.json(current),
  );
  const user = userEvent.setup();
  renderPortal(`/transects/${saved.id}/edit`);
  const map = await editorReady();
  await clickMap(user, POINTS.C);
  await user.click(screen.getByRole("button", { name: "Bewaar" }));
  expect(await screen.findByText(apiErrorMessage("transect_changed"))).toBeVisible();
  expect(listedIds(onTransectList(2))).toEqual(["VBS-001", "VBS-002"]);
  expect(map).toHaveAttribute("data-waypoints", "3");

  current = newer;
  await user.click(screen.getByRole("button", { name: "Laad opnieuw" }));
  expect(await screen.findByRole("heading", { level: 1, name: "Rondje Noord-West" })).toBeVisible();
  expect(screen.queryByText(apiErrorMessage("transect_changed"))).toBeNull();
  expect(listedIds(onTransectList(1))).toEqual(["VBS-001"]);
  expect(screen.getByRole("region", { name: "Kaart van het traject" })).toHaveAttribute(
    "data-waypoints",
    "2",
  );
});

test("Laad opnieuw that fails keeps the drawing and the conflict, and says why", async () => {
  let reloadFails = false;
  api({ routes: { [`PATCH ${transectPath}`]: errorResponse(409, "transect_changed") } });
  answerRequests(
    (url, request) => url.pathname === transectPath && request.method === "GET",
    () => (reloadFails ? errorResponse(404, "not_found") : Response.json(saved)),
  );
  const user = userEvent.setup();
  renderPortal(`/transects/${saved.id}/edit`);
  const map = await editorReady();
  await clickMap(user, POINTS.C);
  await user.click(screen.getByRole("button", { name: "Bewaar" }));
  expect(await screen.findByText(apiErrorMessage("transect_changed"))).toBeVisible();

  reloadFails = true;
  await user.click(screen.getByRole("button", { name: "Laad opnieuw" }));
  expect(await screen.findByText(apiErrorMessage("not_found"))).toBeVisible();
  expect(screen.getByText(apiErrorMessage("transect_changed"))).toBeVisible();
  expect(listedIds(onTransectList(2))).toEqual(["VBS-001", "VBS-002"]);
  expect(map).toHaveAttribute("data-waypoints", "3");
  expect(screen.getByRole("button", { name: "Laad opnieuw" })).toBeEnabled();
});

test("Bewaar refuses while a drain is no longer along the line, until it is taken off", async () => {
  const marked = transectFixture({
    drains: [transectDrain(DRAINS.d1, 1), transectDrain(DRAINS.d3, 2, false)],
  });
  const requests = api({ transect: marked, routes: { [`PATCH ${transectPath}`]: saved } });
  const user = userEvent.setup();
  renderPortal(`/transects/${saved.id}/edit`);
  await editorReady();
  expect(screen.getByText("ligt niet meer langs het traject")).toBeVisible();
  await user.click(screen.getByRole("button", { name: "Bewaar" }));
  expect(screen.getByText(transectDrainsNotAlongMessage)).toBeVisible();
  expect(requestsTo(requests, "PATCH", transectPath)).toHaveLength(0);

  await user.click(screen.getByRole("button", { name: "Haal VBS-003 van het traject" }));
  expect(screen.queryByText(transectDrainsNotAlongMessage)).toBeNull();
  await user.click(screen.getByRole("button", { name: "Bewaar" }));
  await waitFor(() => expect(requestsTo(requests, "PATCH", transectPath)).toHaveLength(1));
  expect(requestsTo(requests, "PATCH", transectPath)[0]!.body).toMatchObject({
    route: { drainIds: [DRAINS.d1.id] },
  });
});

test("Annuleer leaves at once without changes, and asks with changes", async () => {
  api();
  const user = userEvent.setup();
  const first = renderPortal(`/transects/${saved.id}/edit`);
  await editorReady();
  await user.click(screen.getByRole("button", { name: "Annuleer" }));
  await waitFor(() =>
    expect(first.router.state.location.pathname).toBe(`/transects/${saved.id}/drains`),
  );
  expect(screen.queryByRole("alertdialog")).toBeNull();

  await first.router.navigate(`/transects/${saved.id}/edit`);
  await screen.findByRole("button", { name: "Bewaar" });
  await editorReady();
  await clickMap(user, POINTS.C);
  await user.click(screen.getByRole("button", { name: "Annuleer" }));
  const dialog = await screen.findByRole("alertdialog", { name: "Je wijzigingen weggooien?" });
  expect(
    within(dialog).getByText("Wat je hebt getekend en gewijzigd, wordt niet bewaard."),
  ).toBeVisible();
  await user.click(within(dialog).getByRole("button", { name: "Terug" }));
  expect(first.router.state.location.pathname).toBe(`/transects/${saved.id}/edit`);
  expect(listedIds(onTransectList(2))).toEqual(["VBS-001", "VBS-002"]);

  await user.click(screen.getByRole("button", { name: "Annuleer" }));
  await user.click(
    within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Gooi weg" }),
  );
  await waitFor(() =>
    expect(first.router.state.location.pathname).toBe(`/transects/${saved.id}/drains`),
  );
});

test("a changed draft asks before any other way out, a clean or saved one does not", async () => {
  const user = userEvent.setup();
  api();
  const clean = renderPortal(`/transects/${saved.id}/edit`);
  await editorReady();
  await clean.router.navigate("/species");
  await waitFor(() => expect(clean.router.state.location.pathname).toBe("/species"));
  // The router's state moves before the page does: wait until the editor has left the page, so
  // the next `editorReady` cannot find the old one.
  await waitFor(() =>
    expect(screen.queryByRole("region", { name: "Kaart van het traject" })).toBeNull(),
  );
  expect(screen.queryByRole("alertdialog")).toBeNull();
  await clean.router.navigate(`/transects/${saved.id}/edit`);
  const dirty = clean;
  await editorReady();
  await clickMap(user, POINTS.C);
  void dirty.router.navigate("/species");
  const dialog = await screen.findByRole("alertdialog", { name: "Je wijzigingen weggooien?" });
  await user.click(within(dialog).getByRole("button", { name: "Terug" }));
  expect(dirty.router.state.location.pathname).toBe(`/transects/${saved.id}/edit`);
  expect(listedIds(onTransectList(2))).toEqual(["VBS-001", "VBS-002"]);
  void dirty.router.navigate("/species");
  await user.click(
    within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Gooi weg" }),
  );
  await waitFor(() => expect(dirty.router.state.location.pathname).toBe("/species"));
});

test("a changed draft asks the browser before the page unloads, and a saved one does not", async () => {
  const user = userEvent.setup();
  api({ routes: { [`PATCH ${transectPath}`]: saved } });
  renderPortal(`/transects/${saved.id}/edit`);
  await editorReady();
  const unload = () => {
    const event = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(event);
    return event.defaultPrevented;
  };
  expect(unload()).toBe(false);
  await clickMap(user, POINTS.C);
  expect(unload()).toBe(true);
  await user.click(screen.getByRole("button", { name: "Bewaar" }));
  expect(await screen.findByText(`Traject ${saved.name} is bewaard.`)).toBeVisible();
  expect(screen.queryByRole("alertdialog")).toBeNull();
  expect(unload()).toBe(false);
});

test("a new transect's Annuleer goes back to the list of its organization", async () => {
  api();
  const user = userEvent.setup();
  const { router } = renderPortal(`/transects/new?organization=${organizationId}`);
  await editorReady();
  await user.click(screen.getByRole("button", { name: "Annuleer" }));
  await waitFor(() => expect(router.state.location.pathname).toBe("/transects"));
  expect(router.state.location.search).toBe(`?organization=${organizationId}`);
});

test("a street network that fails says so, and is no change to the transect", async () => {
  api({ routes: { "/api/street-network": errorResponse(403, "not_allowed") } });
  const user = userEvent.setup();
  const { router } = renderPortal(`/transects/${saved.id}/edit`);
  expect(await screen.findByText("De straten en paden konden niet laden.")).toBeVisible();
  expect(screen.queryByRole("button", { name: "Ongedaan maken" })).toBeNull();
  expect(listedIds(onTransectList(1))).toEqual(["VBS-001"]);
  await user.click(screen.getByRole("button", { name: "Annuleer" }));
  await waitFor(() => expect(router.state.location.pathname).toBe(`/transects/${saved.id}/drains`));
});

test("the map previews the next leg at the pointer, and drops it on leaving and on a click", async () => {
  api();
  const user = userEvent.setup();
  renderPortal(`/transects/${saved.id}/edit`);
  const map = await editorReady();
  expect(map).toHaveAttribute("data-preview", "none");
  setNextMapClick(POINTS.C);
  await user.click(screen.getByRole("button", { name: "Wijs op de kaart" }));
  expect(map).toHaveAttribute("data-preview", "2");
  expect(map).toHaveAttribute("data-waypoints", "2");
  await user.click(screen.getByRole("button", { name: "Verlaat de kaart" }));
  expect(map).toHaveAttribute("data-preview", "none");
  await user.click(screen.getByRole("button", { name: "Wijs op de kaart" }));
  await clickMap(user, POINTS.C);
  expect(map).toHaveAttribute("data-preview", "none");
  expect(map).toHaveAttribute("data-waypoints", "3");
});

test("a click beyond a limit shows why it was refused", async () => {
  api();
  const user = userEvent.setup();
  renderPortal(`/transects/${saved.id}/edit`);
  const map = await editorReady();
  refuseNextClick("length");
  await clickMap(user, POINTS.C);
  expect(screen.getByRole("status")).toHaveTextContent(transectTooLongMessage);
  expect(map).toHaveAttribute("data-waypoints", "2");
});

test("a passkey confirmation sends the save again once, and toasts once", async () => {
  const admin: MeResponse = {
    ...coordinatorMeFixture,
    user: { ...coordinatorMeFixture.user, hasPasskey: true },
    memberships: [],
    organizationAdminOf: [{ id: organizationId, name: "Paddentrek Voorbeeldstad" }],
    adminConfirmedUntil: null,
  };
  const confirmed = { value: false };
  vi.mocked(startAuthentication).mockImplementation(async () => {
    confirmed.value = true;
    return { id: "x" } as never;
  });
  let patches = 0;
  api({
    me: admin,
    routes: {
      "POST /api/auth/passkey/generate-authenticate-options": { challenge: "c" },
      "POST /api/auth/passkey/verify-authentication": { ok: true },
    },
  });
  answerRequests(
    (url, request) => url.pathname === transectPath && request.method === "PATCH",
    () => {
      patches += 1;
      return confirmed.value ? Response.json(saved) : errorResponse(403, "passkey_required");
    },
  );
  answerRequests(
    (url) => url.pathname === "/api/me",
    () =>
      Response.json(
        confirmed.value ? { ...admin, adminConfirmedUntil: "2099-01-01T00:00:00.000Z" } : admin,
      ),
  );
  const user = userEvent.setup();
  const { router } = renderPortal(`/transects/${saved.id}/edit`, createQueryClient());
  await editorReady();
  await user.click(screen.getByRole("switch", { name: "Actief" }));
  await user.click(screen.getByRole("button", { name: "Bewaar" }));
  const modal = await screen.findByRole("dialog", { name: "Bevestig dat jij het bent" });
  await user.click(within(modal).getByRole("button", { name: "Gebruik je toegangssleutel" }));
  expect(await screen.findByText("Traject Rondje Noord is bewaard.")).toBeVisible();
  await waitFor(() => expect(router.state.location.pathname).toBe(`/transects/${saved.id}/drains`));
  expect(patches).toBe(2);
  expect(screen.getAllByText("Traject Rondje Noord is bewaard.")).toHaveLength(1);
});

test("a cancelled confirmation, then Bewaar and a confirmation, sends one more save", async () => {
  const admin: MeResponse = {
    ...coordinatorMeFixture,
    user: { ...coordinatorMeFixture.user, hasPasskey: true },
    memberships: [],
    organizationAdminOf: [{ id: organizationId, name: "Paddentrek Voorbeeldstad" }],
    adminConfirmedUntil: null,
  };
  const created = transectFixture({ name: "Rondje Oost" });
  const confirmed = { value: false };
  vi.mocked(startAuthentication).mockImplementation(async () => {
    confirmed.value = true;
    return { id: "x" } as never;
  });
  const posts = { before: 0, after: 0 };
  api({
    me: admin,
    routes: {
      [transectPath]: created,
      "POST /api/auth/passkey/generate-authenticate-options": { challenge: "c" },
      "POST /api/auth/passkey/verify-authentication": { ok: true },
    },
  });
  answerRequests(
    (url, request) => url.pathname === createPath && request.method === "POST",
    () => {
      if (!confirmed.value) {
        posts.before += 1;
        return errorResponse(403, "passkey_required");
      }
      posts.after += 1;
      return Response.json(created);
    },
  );
  answerRequests(
    (url) => url.pathname === "/api/me",
    () =>
      Response.json(
        confirmed.value ? { ...admin, adminConfirmedUntil: "2099-01-01T00:00:00.000Z" } : admin,
      ),
  );
  const user = userEvent.setup();
  renderPortal(`/transects/new?organization=${organizationId}`, createQueryClient());
  await editorReady();
  await user.type(screen.getByLabelText("Naam"), "Rondje Oost");
  await clickMap(user, POINTS.A);
  await clickMap(user, POINTS.B);
  await user.click(screen.getByRole("button", { name: "Bewaar" }));
  const first = await screen.findByRole("dialog", { name: "Bevestig dat jij het bent" });
  await user.click(within(first).getByRole("button", { name: "Annuleer" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

  await user.click(screen.getByRole("button", { name: "Bewaar" }));
  const second = await screen.findByRole("dialog", { name: "Bevestig dat jij het bent" });
  await user.click(within(second).getByRole("button", { name: "Gebruik je toegangssleutel" }));
  expect(await screen.findByText("Traject Rondje Oost is bewaard.")).toBeVisible();
  expect(posts).toEqual({ before: 2, after: 1 });
  expect(screen.getAllByText("Traject Rondje Oost is bewaard.")).toHaveLength(1);
});

test("a volunteer's or another group's coordinator's edit address is the not-found page", async () => {
  api({ transect: transectFixture({ mayEdit: false }) });
  renderPortal(`/transects/${saved.id}/edit`);
  expect(
    await screen.findByRole("heading", { level: 1, name: "Deze pagina bestaat niet" }),
  ).toBeVisible();
  expect(screen.queryByRole("button", { name: "Bewaar" })).toBeNull();
});

test("a volunteer's new transect address is the not-found page", async () => {
  api({ me: meFixture });
  renderPortal(`/transects/new?organization=${organizationId}`);
  expect(
    await screen.findByRole("heading", { level: 1, name: "Deze pagina bestaat niet" }),
  ).toBeVisible();
});
