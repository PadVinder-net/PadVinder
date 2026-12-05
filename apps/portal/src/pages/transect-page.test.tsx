import { mockFetch } from "@padvinder/api-client/testing";
import type {
  DrainMapResponse,
  Transect,
  TransectDrain,
  TransectMapItem,
  TransectMapResponse,
} from "@padvinder/contracts";
import { coordinatorMeFixture } from "@padvinder/contracts/fixtures";
import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, test, vi } from "vitest";
import { renderPortal } from "../testing/render-portal";

vi.mock("@padvinder/ui/map", async () =>
  (await import("../testing/map-view-stub")).mapModuleWithStub(),
);

const organizationId = coordinatorMeFixture.memberships[0]!.workingGroup.organization.id;

function drain(
  id: string,
  municipalId: string,
  position: number | null,
  alongLine = true,
): TransectDrain {
  return {
    id,
    municipalId,
    street: null,
    houseNumber: null,
    longitude: 5.17,
    latitude: 52.03,
    position,
    alongLine,
  };
}

function transectFixture(overrides: Partial<Transect> = {}): Transect {
  return {
    id: "t1",
    organizationId,
    workingGroup: { id: "g1", name: "Noord" },
    kind: "drain",
    name: "Rondje Noord",
    color: "#1f77b4",
    active: true,
    lengthM: 1100,
    checkStatus: { status: "due", decidingAttemptAt: null },
    runningRounds: [],
    line: {
      type: "LineString",
      coordinates: [
        [5.17, 52.03],
        [5.18, 52.04],
      ],
    },
    waypoints: { type: "MultiPoint", coordinates: [] },
    drains: [drain("d1", "VBS-001", 2), drain("d3", "VBS-003", 1), drain("d7", "VBS-007", 3)],
    alongDrains: [drain("d9", "VBS-009", null)],
    updatedAt: "2026-12-01T10:00:00.000000Z",
    mayEdit: true,
    ...overrides,
  };
}

function api(transect: Transect | Response) {
  const drains: DrainMapResponse = {
    drains: ["d1", "d3", "d7", "d9", "d11", "d12"].map((id) => ({
      id,
      municipalId: id,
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
    })),
  };
  const other: TransectMapItem = {
    id: "t2",
    name: "Stationsroute",
    kind: "drain",
    color: "#ff7f0e",
    active: true,
    workingGroup: { id: "g2", name: "Zuid" },
    drainCount: 2,
    lengthM: 500,
    checkStatus: { status: "due", decidingAttemptAt: null },
    runningRounds: [],
    line: {
      type: "LineString",
      coordinates: [
        [5.19, 52.05],
        [5.2, 52.06],
      ],
    },
  };
  const transects: TransectMapResponse = { transects: [other] };
  mockFetch({
    "/api/me": coordinatorMeFixture,
    "/api/transects/t1": transect,
    [`/api/organizations/${organizationId}/transects/map`]: transects,
    [`/api/organizations/${organizationId}/drains/map`]: drains,
  });
}

test("shows the name, the subtitle and the drains in walking order", async () => {
  api(transectFixture());
  renderPortal("/transects/t1");
  expect(await screen.findByRole("heading", { level: 1, name: "Rondje Noord" })).toBeVisible();
  expect(screen.getByText("Puttenroute · Noord · 3 putten · 1,1 km · Actief ✓")).toBeVisible();
  const list = screen.getByRole("list", { name: /Putten op dit traject \(3\)/ });
  expect(
    within(list)
      .getAllByRole("listitem")
      .map((item) => item.textContent),
  ).toEqual([
    expect.stringMatching(/^1\.VBS-003/),
    expect.stringMatching(/^2\.VBS-001/),
    expect.stringMatching(/^3\.VBS-007/),
  ]);
});

test("the breadcrumb leads back to Trajecten, with the transect as the current page", async () => {
  api(transectFixture());
  const user = userEvent.setup();
  const { router } = renderPortal("/transects/t1");
  const breadcrumb = await screen.findByRole("navigation", { name: "Kruimelpad" });
  expect(within(breadcrumb).getByText("Rondje Noord")).toHaveAttribute("aria-current", "page");
  expect(within(breadcrumb).getAllByRole("link")).toHaveLength(1);
  await user.click(within(breadcrumb).getByRole("link", { name: "Trajecten" }));
  expect(router.state.location.pathname).toBe("/transects");
  expect(router.state.location.search).toBe(`?organization=${organizationId}`);
});

test("the breadcrumb's Trajecten leads to the list of the transect's own organization", async () => {
  const second = "0192f3c0-0000-7000-8000-0000000000b2";
  mockFetch({
    "/api/me": coordinatorMeFixture,
    "/api/transects/t1": transectFixture({ organizationId: second }),
    [`/api/organizations/${second}/transects/map`]: { transects: [] },
    [`/api/organizations/${second}/drains/map`]: { drains: [] },
  });
  renderPortal("/transects/t1");
  const breadcrumb = await screen.findByRole("navigation", { name: "Kruimelpad" });
  expect(within(breadcrumb).getByRole("link", { name: "Trajecten" })).toHaveAttribute(
    "href",
    `/transects?organization=${second}`,
  );
});

test("Wijzig is a link to the editor with mayEdit", async () => {
  api(transectFixture());
  renderPortal("/transects/t1");
  expect(await screen.findByRole("link", { name: "Wijzig" })).toHaveAttribute(
    "href",
    "/transects/t1/edit",
  );
});

test("Wijzig is absent without mayEdit", async () => {
  api(transectFixture({ mayEdit: false }));
  renderPortal("/transects/t1");
  await screen.findByRole("heading", { level: 1, name: "Rondje Noord" });
  expect(screen.queryByRole("link", { name: "Wijzig" })).toBeNull();
});

test("a drain no longer along the line is marked", async () => {
  api(transectFixture({ drains: [drain("d1", "VBS-001", 1, false), drain("d3", "VBS-003", 2)] }));
  renderPortal("/transects/t1");
  expect(await screen.findByText("ligt niet meer langs het traject")).toBeVisible();
  expect(screen.getAllByText("ligt niet meer langs het traject")).toHaveLength(1);
});

test("the map numbers the drains on it, dashes those along it and greys the rest", async () => {
  api(transectFixture());
  renderPortal("/transects/t1");
  const map = await screen.findByRole("region", { name: "Kaart van het traject" });
  await vi.waitFor(() => expect(map).toHaveAttribute("data-drains-muted", "2"));
  expect(map).toHaveAttribute("data-drains-numbered", "3");
  expect(map).toHaveAttribute("data-drains-along", "1");
  expect(screen.getByRole("button", { name: "Traject t2" })).toBeInTheDocument();
});

test.each([404, 403])("a transect answered with %i is the not-found page", async (status) => {
  api(
    Response.json(
      {
        statusCode: status,
        error: "x",
        message: "x",
        code: status === 404 ? "not_found" : "not_allowed",
      },
      { status },
    ),
  );
  renderPortal("/transects/t1");
  expect(
    await screen.findByRole("heading", { level: 1, name: "Deze pagina bestaat niet" }),
  ).toBeVisible();
});

test("a route being walked shows its chip and who walks it, under the title", async () => {
  api(
    transectFixture({
      checkStatus: { status: "beingWalked", decidingAttemptAt: null },
      runningRounds: [
        {
          id: "0192f3c0-0000-7000-8000-0000000000b1",
          isOwn: false,
          person: { kind: "named", name: "Sanne de Vries" },
          startedAt: "2026-12-02T20:15:00+01:00",
        },
      ],
    }),
  );
  renderPortal("/transects/t1");
  await screen.findByRole("heading", { level: 1, name: "Rondje Noord" });
  expect(screen.getByText("Wordt nu gelopen")).toBeVisible();
  expect(screen.getByText(/^Wordt nu gelopen door Sanne de Vries, sinds /)).toBeVisible();
});

test("a route not being walked shows its chip and the age of its deciding check", async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-03T12:00:00+01:00") });
  try {
    api(
      transectFixture({
        checkStatus: { status: "canRecheck", decidingAttemptAt: "2026-11-30T20:00:00+01:00" },
      }),
    );
    renderPortal("/transects/t1");
    await screen.findByRole("heading", { level: 1, name: "Rondje Noord" });
    expect(screen.getByText("Kan weer")).toBeVisible();
    expect(screen.getByText("Laatste controle 3 dagen geleden")).toBeVisible();
  } finally {
    vi.useRealTimers();
  }
});

test("a regular transect shows no check status", async () => {
  api(
    transectFixture({
      kind: "regular",
      checkStatus: { status: "canRecheck", decidingAttemptAt: "2026-11-30T20:00:00+01:00" },
    }),
  );
  renderPortal("/transects/t1");
  await screen.findByRole("heading", { level: 1, name: "Rondje Noord" });
  expect(screen.queryByText("Kan weer")).toBeNull();
  expect(screen.queryByText(/^Laatste controle/)).toBeNull();
});
