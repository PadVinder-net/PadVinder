import { mockFetch } from "@padvinder/api-client/testing";
import type { DrainImport, MeResponse } from "@padvinder/contracts";
import { coordinatorMeFixture } from "@padvinder/contracts/fixtures";
import { dismissAllToasts } from "@padvinder/ui";
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeAll, expect, test, vi } from "vitest";
import { renderPortal } from "../testing/render-portal";
import { answerRequests } from "../testing/requests";

vi.mock("@padvinder/ui/map", async () =>
  (await import("../testing/map-view-stub")).mapModuleWithStub(),
);

const voorbeeldstad = "0192f3c0-0000-7000-8000-0000000000a1";

beforeAll(() => {
  Element.prototype.hasPointerCapture ??= () => false;
  Element.prototype.releasePointerCapture ??= () => {};
  Element.prototype.scrollIntoView ??= () => {};
});
afterEach(() => dismissAllToasts());

const organizationAdminMe: MeResponse = {
  ...coordinatorMeFixture,
  organizationAdminOf: [{ id: voorbeeldstad, name: "Paddentrek Voorbeeldstad" }],
};

const preparing: DrainImport = {
  id: "import-1",
  organizationId: voorbeeldstad,
  fileName: "putten.geojson",
  rowCount: 2,
  srid: 28992,
  sridSource: "file",
  status: "preparing",
  stage: "fetching_streets",
  createdAt: "2026-12-01T10:00:00.000+01:00",
  readyAt: null,
  appliedAt: null,
  counts: null,
};

function geojson(count: number): string {
  return JSON.stringify({
    type: "FeatureCollection",
    crs: { type: "name", properties: { name: "urn:ogc:def:crs:EPSG::28992" } },
    features: Array.from({ length: count }, (_, i) => ({
      type: "Feature",
      properties: { id: `P-${i + 1}` },
      geometry: { type: "Point", coordinates: [138000 + i, 455000 + i] },
    })),
  });
}

test("step 1 uploads and opens the overview page", async () => {
  mockFetch({ "/api/me": organizationAdminMe, "/api/drain-imports/import-1": preparing });
  answerRequests(
    (url, request) =>
      request.method === "POST" &&
      url.pathname === `/api/organizations/${voorbeeldstad}/drain-imports`,
    () => {
      posted += 1;
      return Response.json(preparing, { status: 201 });
    },
  );
  let posted = 0;
  const user = userEvent.setup();
  const { router } = renderPortal(`/drains/import?organization=${voorbeeldstad}`);
  expect(await screen.findByRole("heading", { level: 1, name: "Putten importeren" })).toBeVisible();
  await user.upload(screen.getByLabelText("Bestand"), new File([geojson(2)], "putten.geojson"));
  await screen.findByText("putten.geojson · 2 putten gevonden");
  await user.click(screen.getByRole("button", { name: "Volgende" }));
  await waitFor(() => expect(router.state.location.pathname).toBe("/drains/imports/import-1"));
  expect(await screen.findByText("putten.geojson · 2 putten")).toBeVisible();
  expect(posted).toBe(1);
});

test("a refused file lists its rows and stays on step 1", async () => {
  mockFetch({ "/api/me": organizationAdminMe });
  answerRequests(
    (url, request) => request.method === "POST" && url.pathname.endsWith("/drain-imports"),
    () =>
      Response.json(
        {
          statusCode: 400,
          error: "Bad Request",
          message: "x",
          code: "invalid_drain_file",
          issues: [{ path: "features.1.properties.id", message: "x", code: "missing_id" }],
        },
        { status: 400 },
      ),
  );
  const user = userEvent.setup();
  const { router } = renderPortal(`/drains/import?organization=${voorbeeldstad}`);
  await user.upload(
    await screen.findByLabelText("Bestand"),
    new File([geojson(2)], "putten.geojson"),
  );
  await screen.findByText("putten.geojson · 2 putten gevonden");
  await user.click(screen.getByRole("button", { name: "Volgende" }));
  expect(await screen.findByText("Rij 2: geen putnummer (id).")).toBeVisible();
  expect(
    screen.getByText("Dit bestand is niet geïmporteerd. Pas het aan en probeer het opnieuw."),
  ).toBeVisible();
  expect(router.state.location.pathname).toBe("/drains/import");
});

test("someone who is only a coordinator sees the not-found page", async () => {
  mockFetch({ "/api/me": coordinatorMeFixture });
  renderPortal("/drains/import");
  expect(
    await screen.findByRole("heading", { level: 1, name: "Deze pagina bestaat niet" }),
  ).toBeVisible();
});
