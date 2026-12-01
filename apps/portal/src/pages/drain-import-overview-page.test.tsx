import { createQueryClient } from "@padvinder/api-client";
import { mockFetch } from "@padvinder/api-client/testing";
import type {
  DrainImport,
  DrainImportMapResponse,
  DrainImportRow,
  MeResponse,
} from "@padvinder/contracts";
import { coordinatorMeFixture } from "@padvinder/contracts/fixtures";
import { dismissAllToasts } from "@padvinder/ui";
import { startAuthentication } from "@simplewebauthn/browser";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeAll, expect, test, vi } from "vitest";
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

const org = "0192f3c0-0000-7000-8000-0000000000a1";

beforeAll(() => {
  Element.prototype.hasPointerCapture ??= () => false;
  Element.prototype.releasePointerCapture ??= () => {};
  Element.prototype.scrollIntoView ??= () => {};
});
afterEach(() => dismissAllToasts());

const adminMe: MeResponse = {
  ...coordinatorMeFixture,
  organizationAdminOf: [{ id: org, name: "Paddentrek Voorbeeldstad" }],
};

const base: DrainImport = {
  id: "import-1",
  organizationId: org,
  fileName: "putten.geojson",
  rowCount: 22,
  srid: 28992,
  sridSource: "file",
  status: "preparing",
  stage: "fetching_streets",
  createdAt: "2026-12-01T10:00:00.000+01:00",
  readyAt: null,
  appliedAt: null,
  counts: null,
};
const counts = { all: 25, new: 18, changed: 3, unchanged: 3, missing: 1, farFromStreet: 0 };
const ready: DrainImport = {
  ...base,
  status: "ready",
  stage: null,
  readyAt: "2026-12-01T10:01:00.000+01:00",
  counts,
};

function row(id: string, change: DrainImportRow["change"]): DrainImportRow {
  return {
    id,
    municipalId: `P-${id}`,
    change,
    typeFrom: null,
    typeTo: null,
    typeChanged: false,
    movedM: null,
    street: "Esdoornlaan",
    houseNumber: null,
    farFromStreet: false,
    noLongerAlong: [],
  };
}
const rows = [
  row("r1", "new"),
  row("r2", "new"),
  { ...row("r3", "changed"), noLongerAlong: [{ transectId: "t1", name: "Rondje Noord" }] },
  row("r4", "unchanged"),
];

/**
 * A fake import API. `states` are the answers of `GET /api/drain-imports/{id}` in order (the last
 * repeats); the rows and the map follow the filter. Returns the current state holder and the
 * requests.
 */
function fakeApi(
  me: MeResponse,
  states: DrainImport[],
  {
    onPost,
    routes = {},
  }: { onPost?: (action: string) => Response | undefined; routes?: Record<string, unknown> } = {},
) {
  mockFetch({ "/api/me": me, ...routes });
  const state = { calls: 0, current: states[0]! };
  answerRequests(
    (url) => url.pathname.startsWith("/api/drain-imports/"),
    (url) => {
      const [, , , id, tail, extra] = url.pathname.split("/");
      void id;
      if (tail === "rows") {
        const filter = url.searchParams.get("filter") ?? "all";
        return Response.json({
          rows: rows.filter((r) => filter === "all" || r.change === filter),
          nextCursor: null,
        });
      }
      if (tail === "map") {
        const filter = url.searchParams.get("filter") ?? "all";
        const body: DrainImportMapResponse = {
          changes: rows
            .filter((r) => filter === "all" || r.change === filter)
            .map((r, i) => ({
              id: r.id,
              municipalId: r.municipalId,
              longitude: 5.17 + i / 1000,
              latitude: 52.03,
              change: r.change,
              previous: null,
            })),
        };
        return Response.json(body);
      }
      if (extra !== undefined || tail !== undefined) {
        const answered = onPost?.(tail!);
        if (answered) return answered;
        return Response.json(state.current);
      }
      state.current = states[Math.min(state.calls, states.length - 1)]!;
      state.calls += 1;
      return Response.json(state.current);
    },
  );
  const requests = recordRequests();
  return { state, requests };
}

const post = (requests: ReturnType<typeof recordRequests>, action: string) =>
  requests.filter((r) => r.method === "POST" && r.path.endsWith(`/${action}`));

test("while preparing, the page polls and shows the overview when it is ready", async () => {
  fakeApi(adminMe, [base, { ...base, stage: "building_overview" }, ready]);
  renderPortal("/drains/imports/import-1");
  expect(await screen.findByText("putten.geojson · 22 putten")).toBeVisible();
  expect(screen.getByText(/Je krijgt een mail als het klaar is/)).toBeVisible();
  expect(screen.queryByRole("button", { name: "Importeer" })).not.toBeInTheDocument();
  expect(
    await screen.findByText("putten.geojson · 22 putten · controleer wat er verandert", undefined, {
      timeout: 8000,
    }),
  ).toBeVisible();
  expect(screen.getByRole("button", { name: "Importeer" })).toBeVisible();
  expect(await screen.findByRole("row", { name: /P-r1/ })).toBeVisible();
}, 20000);

test("a failed fetch offers Probeer opnieuw, which goes back to waiting", async () => {
  const { requests } = fakeApi(adminMe, [{ ...base, status: "failed", stage: null }], {
    onPost: (action) => (action === "retry" ? Response.json(base) : undefined),
  });
  const user = userEvent.setup();
  renderPortal("/drains/imports/import-1");
  expect(await screen.findByText("Het ophalen van de straten is niet gelukt.")).toBeVisible();
  expect(screen.queryByText(/Je krijgt een mail/)).not.toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: "Probeer opnieuw" }));
  await waitFor(() => expect(post(requests, "retry")).toHaveLength(1));
  await waitFor(() =>
    expect(
      screen.queryByText("Het ophalen van de straten is niet gelukt."),
    ).not.toBeInTheDocument(),
  );
  expect(screen.getByText(/Je krijgt een mail als het klaar is/)).toBeVisible();
});

test("the badges filter the table and the map together, through the server", async () => {
  const { requests } = fakeApi(adminMe, [ready]);
  const user = userEvent.setup();
  const { router } = renderPortal("/drains/imports/import-1");
  await screen.findByRole("row", { name: /P-r4/ });
  await screen.findByRole("button", { name: "Wijziging r4" });
  expect(screen.getByRole("radio", { name: "Alles (25)" })).toBeVisible();
  expect(screen.queryByRole("radio", { name: /ver van een straat/ })).not.toBeInTheDocument();
  const mount = screen.getByTestId("map-view-stub").getAttribute("data-mount");
  const badges = screen.getByRole("radio", { name: "18 nieuw" });
  await user.click(badges);
  await waitFor(() =>
    expect(new URLSearchParams(router.state.location.search).get("filter")).toBe("new"),
  );
  await waitFor(() => expect(screen.queryByRole("row", { name: /P-r4/ })).not.toBeInTheDocument());
  await waitFor(() =>
    expect(screen.queryByRole("button", { name: "Wijziging r4" })).not.toBeInTheDocument(),
  );
  expect(screen.getByRole("row", { name: /P-r1/ })).toBeVisible();
  expect(screen.getByRole("button", { name: "Wijziging r1" })).toBeVisible();
  expect(screen.getByRole("radio", { name: "18 nieuw" })).toBe(badges);
  expect(screen.getByTestId("map-view-stub")).toHaveAttribute("data-mount", mount!);
  expect(
    requests.some((r) => r.path.endsWith("/rows")) && requests.some((r) => r.path.endsWith("/map")),
  ).toBe(true);
});

test("hovering a row accents the change on the map", async () => {
  fakeApi(adminMe, [ready]);
  const user = userEvent.setup();
  renderPortal("/drains/imports/import-1");
  await screen.findByRole("button", { name: "Wijziging r1" });
  await user.hover(await screen.findByRole("row", { name: /P-r1/ }));
  expect(screen.getByTestId("map-view-stub")).toHaveAttribute("data-hovered", "importChange:r1");
  await user.unhover(screen.getByRole("row", { name: /P-r1/ }));
  await user.hover(screen.getByRole("button", { name: "Wijziging r2" }));
  expect(screen.getByRole("row", { name: /P-r2/ })).toHaveAttribute("data-hovered", "true");
});

test("Importeer asks first, with the counts and Terug, then shows the result", async () => {
  const applied: DrainImport = {
    ...ready,
    status: "applied",
    appliedAt: "2026-12-01T10:05:00.000+01:00",
  };
  const { requests } = fakeApi(adminMe, [ready], {
    onPost: (action) => (action === "apply" ? Response.json(applied) : undefined),
  });
  const user = userEvent.setup();
  renderPortal("/drains/imports/import-1");
  await user.click(await screen.findByRole("button", { name: "Importeer" }));
  const dialog = screen.getByRole("alertdialog", { name: "Putten importeren?" });
  expect(dialog).toHaveTextContent(
    "Er komen 18 nieuwe putten bij en 3 putten veranderen. Dit kun je niet ongedaan maken.",
  );
  await user.click(within(dialog).getByRole("button", { name: "Terug" }));
  expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
  expect(post(requests, "apply")).toHaveLength(0);

  await user.click(screen.getByRole("button", { name: "Importeer" }));
  await user.click(
    within(screen.getByRole("alertdialog")).getByRole("button", { name: "Importeer" }),
  );
  expect(await screen.findByText("De putten zijn geïmporteerd.")).toBeVisible();
  expect(screen.getByRole("link", { name: "Bekijk de putten" })).toHaveAttribute(
    "href",
    `/drains?organization=${org}`,
  );
  expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
  expect(post(requests, "apply")).toHaveLength(1);
});

test("an outdated import closes the dialog, says so and waits for the new overview", async () => {
  fakeApi(adminMe, [ready, { ...base, stage: "building_overview" }], {
    onPost: (action) => (action === "apply" ? errorResponse(409, "import_outdated") : undefined),
  });
  const user = userEvent.setup();
  renderPortal("/drains/imports/import-1");
  await user.click(await screen.findByRole("button", { name: "Importeer" }));
  await user.click(
    within(screen.getByRole("alertdialog")).getByRole("button", { name: "Importeer" }),
  );
  expect(
    await screen.findByText(
      "Er is intussen een andere import doorgevoerd. Het overzicht wordt opnieuw gemaakt.",
    ),
  ).toBeVisible();
  expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
  expect(screen.getByText(/Je krijgt een mail als het klaar is/)).toBeVisible();
  expect(screen.queryByRole("button", { name: "Importeer" })).not.toBeInTheDocument();
});

test("another error stays in the dialog", async () => {
  fakeApi(adminMe, [ready], {
    onPost: (action) => (action === "apply" ? errorResponse(500, "internal_error") : undefined),
  });
  const user = userEvent.setup();
  renderPortal("/drains/imports/import-1");
  await user.click(await screen.findByRole("button", { name: "Importeer" }));
  const dialog = screen.getByRole("alertdialog");
  await user.click(within(dialog).getByRole("button", { name: "Importeer" }));
  expect(await within(dialog).findByRole("alert")).toBeVisible();
  expect(screen.getByRole("alertdialog")).toBeVisible();
});

test("a passkey confirmation applies once after the modal", async () => {
  const unconfirmed: MeResponse = {
    ...adminMe,
    user: { ...adminMe.user, hasPasskey: true },
    adminConfirmedUntil: null,
  };
  const applied: DrainImport = {
    ...ready,
    status: "applied",
    appliedAt: "2026-12-01T10:05:00.000+01:00",
  };
  const confirmed = { value: false };
  vi.mocked(startAuthentication).mockImplementation(async () => {
    confirmed.value = true;
    return { id: "x" } as never;
  });
  const { requests } = fakeApi(unconfirmed, [ready], {
    routes: {
      "POST /api/auth/passkey/generate-authenticate-options": { challenge: "c" },
      "POST /api/auth/passkey/verify-authentication": { ok: true },
    },
    onPost: (action) =>
      action === "apply"
        ? confirmed.value
          ? Response.json(applied)
          : errorResponse(403, "passkey_required")
        : undefined,
  });
  answerRequests(
    (url) => url.pathname === "/api/me",
    () =>
      Response.json(
        confirmed.value
          ? { ...unconfirmed, adminConfirmedUntil: "2099-01-01T00:00:00.000Z" }
          : unconfirmed,
      ),
  );
  const user = userEvent.setup();
  renderPortal("/drains/imports/import-1", createQueryClient());
  await user.click(await screen.findByRole("button", { name: "Importeer" }));
  await user.click(
    within(screen.getByRole("alertdialog")).getByRole("button", { name: "Importeer" }),
  );
  const modal = await screen.findByRole("dialog", { name: "Bevestig dat jij het bent" });
  await user.click(within(modal).getByRole("button", { name: "Gebruik je toegangssleutel" }));
  expect(await screen.findByText("De putten zijn geïmporteerd.")).toBeVisible();
  expect(post(requests, "apply")).toHaveLength(2);
  expect(vi.mocked(startAuthentication)).toHaveBeenCalledTimes(1);
});

test.each([
  ["applied", "De putten zijn geïmporteerd.", "Bekijk de putten", `/drains?organization=${org}`],
  [
    "discarded",
    "De import is geannuleerd.",
    "Importeer putten",
    `/drains/import?organization=${org}`,
  ],
  [
    "expired",
    "Dit overzicht is verlopen. Importeer het bestand opnieuw.",
    "Importeer putten",
    `/drains/import?organization=${org}`,
  ],
] as const)(
  "an %s import opened from the mail shows its state, not step 3",
  async (status, text, link, href) => {
    fakeApi(adminMe, [{ ...ready, status, stage: null }]);
    renderPortal("/drains/imports/import-1");
    expect(await screen.findByText(text)).toBeVisible();
    expect(screen.getByRole("link", { name: link })).toHaveAttribute("href", href);
    expect(screen.queryByRole("button", { name: "Importeer" })).not.toBeInTheDocument();
    expect(screen.queryByTestId("map-view-stub")).not.toBeInTheDocument();
  },
);

test("an import that is gone or not ours shows the not-found page", async () => {
  mockFetch({ "/api/me": adminMe, "/api/drain-imports/import-1": errorResponse(404, "not_found") });
  renderPortal("/drains/imports/import-1");
  expect(
    await screen.findByRole("heading", { level: 1, name: "Deze pagina bestaat niet" }),
  ).toBeVisible();
});

test("Annuleer import discards and returns to the drains with a toast", async () => {
  const discarded: DrainImport = { ...ready, status: "discarded" };
  const { requests } = fakeApi(adminMe, [ready], {
    onPost: (action) => (action === "discard" ? Response.json(discarded) : undefined),
  });
  const user = userEvent.setup();
  const { router } = renderPortal("/drains/imports/import-1");
  await user.click(await screen.findByRole("button", { name: "Annuleer import" }));
  await waitFor(() => expect(router.state.location.pathname).toBe("/drains"));
  expect(router.state.location.search).toBe(`?organization=${org}`);
  expect(post(requests, "discard")).toHaveLength(1);
  expect(await screen.findByText("De import is geannuleerd.")).toBeVisible();
});

test("a moved drain that left a transect says so in the import overview", async () => {
  fakeApi(adminMe, [ready]);
  renderPortal("/drains/imports/import-1");
  const rowElement = await screen.findByRole("row", { name: /P-r3/ });
  expect(within(rowElement).getByText(/ligt niet meer langs traject Rondje Noord/)).toBeVisible();
});
