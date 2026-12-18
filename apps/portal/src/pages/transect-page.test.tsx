import { mockFetch } from "@padvinder/api-client/testing";
import type {
  DrainMapResponse,
  Transect,
  TransectDrain,
  TransectMapItem,
  TransectMapResponse,
  TransectRoundListResponse,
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

const rounds: TransectRoundListResponse = {
  rounds: [
    {
      id: "0192f3c0-0000-7000-8000-0000000000c2",
      startedAt: "2026-12-02T20:15:00+01:00",
      endedAt: null,
      endedBy: null,
      person: { kind: "named", name: "Sanne de Vries" },
      drainCount: 2,
      failedCount: 0,
    },
    {
      id: "0192f3c0-0000-7000-8000-0000000000c1",
      startedAt: "2026-12-01T19:00:00+01:00",
      endedAt: "2026-12-01T20:00:00+01:00",
      endedBy: "system",
      person: { kind: "memberOf", workingGroupName: "Zuid" },
      drainCount: 3,
      failedCount: 1,
    },
  ],
  nextCursor: null,
};

function api(
  transect: Transect | Response,
  roundsAnswer: TransectRoundListResponse | Response = rounds,
) {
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
    "/api/transects/t1/rounds": roundsAnswer,
    [`/api/organizations/${organizationId}/transects/map`]: transects,
    [`/api/organizations/${organizationId}/drains/map`]: drains,
  });
}

test("shows the name, the subtitle and the drains in walking order", async () => {
  api(transectFixture());
  renderPortal("/transects/t1/drains");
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
    "/api/transects/t1/rounds": rounds,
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
  renderPortal("/transects/t1/drains");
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

test("the transect's own address opens Rondes, with the route's rounds newest first", async () => {
  api(transectFixture());
  const { router } = renderPortal("/transects/t1");
  const table = await screen.findByRole("table");
  expect(router.state.location.pathname).toBe("/transects/t1/rounds");
  const tabs = screen.getByRole("navigation", { name: "Traject" });
  expect(
    within(tabs)
      .getAllByRole("link")
      .map((link) => link.textContent),
  ).toEqual(["Rondes", "Putten"]);
  expect(within(tabs).getByRole("link", { name: "Rondes" })).toHaveAttribute(
    "aria-current",
    "page",
  );
  const rows = within(table).getAllByRole("row").slice(1);
  expect(rows.map((row) => row.textContent)).toEqual([
    expect.stringMatching(/Loopt nogSanne de Vries20$/),
    expect.stringMatching(/Gesloten door het systeemEen lid van Zuid31$/),
  ]);
  expect(screen.queryByRole("list", { name: /Putten op dit traject/ })).toBeNull();
});

test("Putten shows the drains, and Rondes leads back to the rounds", async () => {
  api(transectFixture());
  const user = userEvent.setup();
  const { router } = renderPortal("/transects/t1/rounds");
  const tabs = await screen.findByRole("navigation", { name: "Traject" });
  await user.click(within(tabs).getByRole("link", { name: "Putten" }));
  expect(router.state.location.pathname).toBe("/transects/t1/drains");
  expect(await screen.findByRole("list", { name: /Putten op dit traject \(3\)/ })).toBeVisible();
  expect(screen.queryByRole("table")).toBeNull();
  await user.click(within(tabs).getByRole("link", { name: "Rondes" }));
  expect(router.state.location.pathname).toBe("/transects/t1/rounds");
  expect(await screen.findByRole("table")).toBeVisible();
});

test("more rounds load on Toon meer rondes", async () => {
  const cursor = "2026-12-01T18:00:00.000000Z_0192f3c0-0000-7000-8000-0000000000c1";
  const older = {
    ...rounds.rounds[1]!,
    id: "0192f3c0-0000-7000-8000-0000000000c0",
    person: { kind: "deletedAccount" as const },
  };
  mockFetch({
    "/api/me": coordinatorMeFixture,
    "/api/transects/t1": transectFixture(),
    "/api/transects/t1/rounds": (request: Request) =>
      new URL(request.url).searchParams.get("cursor") === cursor
        ? { rounds: [older], nextCursor: null }
        : { ...rounds, nextCursor: cursor },
    [`/api/organizations/${organizationId}/transects/map`]: { transects: [] },
    [`/api/organizations/${organizationId}/drains/map`]: { drains: [] },
  });
  const user = userEvent.setup();
  renderPortal("/transects/t1/rounds");
  await user.click(await screen.findByRole("button", { name: "Toon meer rondes" }));
  expect(await screen.findByText("Verwijderd account")).toBeVisible();
  expect(screen.getAllByRole("row")).toHaveLength(4);
  expect(screen.queryByRole("button", { name: "Toon meer rondes" })).toBeNull();
});

test("a volunteer's 403 on the rounds says so, and the tabs stay", async () => {
  api(
    transectFixture(),
    Response.json(
      { statusCode: 403, error: "x", message: "x", code: "not_allowed" },
      { status: 403 },
    ),
  );
  renderPortal("/transects/t1/rounds");
  expect(await screen.findByRole("alert")).toBeVisible();
  expect(screen.getByRole("navigation", { name: "Traject" })).toBeVisible();
});
