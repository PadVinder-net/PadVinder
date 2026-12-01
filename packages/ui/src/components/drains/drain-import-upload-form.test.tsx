import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeAll, expect, test, vi } from "vitest";
import { DrainImportUploadForm, type DrainImportUploadFormProps } from "./drain-import-upload-form";

beforeAll(() => {
  // jsdom lacks what Radix's select uses to open and scroll its list.
  Element.prototype.hasPointerCapture ??= () => false;
  Element.prototype.releasePointerCapture ??= () => {};
  Element.prototype.scrollIntoView ??= () => {};
});

function geojson(count: number, crs: boolean): string {
  return JSON.stringify({
    type: "FeatureCollection",
    ...(crs ? { crs: { type: "name", properties: { name: "urn:ogc:def:crs:EPSG::28992" } } } : {}),
    features: Array.from({ length: count }, (_, i) => ({
      type: "Feature",
      properties: { id: `P-${i + 1}` },
      geometry: { type: "Point", coordinates: [138000 + i, 455000 + i] },
    })),
  });
}

function setup(props: Partial<DrainImportUploadFormProps> = {}) {
  const onSubmit = vi.fn();
  render(
    <DrainImportUploadForm
      organizations={[]}
      organizationId="org-1"
      onOrganizationChange={() => {}}
      pending={false}
      error={null}
      issues={[]}
      onSubmit={onSubmit}
      {...props}
    />,
  );
  return onSubmit;
}

test("a file with a crs shows its summary and its coordinate system, read only", async () => {
  const user = userEvent.setup();
  setup();
  await user.upload(
    screen.getByLabelText("Bestand"),
    new File([geojson(24, true)], "putten-voorbeeldstad.geojson"),
  );
  expect(
    await screen.findByText("putten-voorbeeldstad.geojson · 24 putten gevonden"),
  ).toBeVisible();
  expect(screen.getByText("RD New (EPSG:28992) uit het bestand")).toBeVisible();
  expect(screen.queryByRole("combobox", { name: "Coördinatenstelsel" })).toBeNull();
});

test("without a crs, Volgende asks for the coordinate system, then submits the choice", async () => {
  const user = userEvent.setup();
  const onSubmit = setup();
  const file = new File([geojson(3, false)], "putten.geojson");
  await user.upload(screen.getByLabelText("Bestand"), file);
  expect(await screen.findByText("putten.geojson · 3 putten gevonden")).toBeVisible();
  await user.click(screen.getByRole("button", { name: "Volgende" }));
  expect(screen.getByText("Kies het coördinatenstelsel van het bestand.")).toBeVisible();
  expect(onSubmit).not.toHaveBeenCalled();
  await user.click(screen.getByRole("combobox", { name: "Coördinatenstelsel" }));
  await user.click(screen.getByRole("option", { name: "RD New (EPSG:28992)" }));
  await user.click(screen.getByRole("button", { name: "Volgende" }));
  expect(onSubmit).toHaveBeenCalledWith({ file, srid: 28992 });
});

test("a file with a crs submits without a srid", async () => {
  const user = userEvent.setup();
  const onSubmit = setup();
  const file = new File([geojson(1, true)], "een.geojson");
  await user.upload(screen.getByLabelText("Bestand"), file);
  await screen.findByText("een.geojson · 1 put gevonden");
  await user.click(screen.getByRole("button", { name: "Volgende" }));
  expect(onSubmit).toHaveBeenCalledWith({ file });
});

test("a second file without a crs resets the system to a choice", async () => {
  const user = userEvent.setup();
  const onSubmit = setup();
  await user.upload(
    screen.getByLabelText("Bestand"),
    new File([geojson(2, true)], "eerste.geojson"),
  );
  expect(await screen.findByText("RD New (EPSG:28992) uit het bestand")).toBeVisible();
  const second = new File([geojson(5, false)], "tweede.geojson");
  await user.upload(screen.getByLabelText("Bestand"), second);
  expect(await screen.findByText("tweede.geojson · 5 putten gevonden")).toBeVisible();
  expect(screen.queryByText("eerste.geojson · 2 putten gevonden")).toBeNull();
  expect(screen.queryByText("RD New (EPSG:28992) uit het bestand")).toBeNull();
  expect(screen.getByRole("combobox", { name: "Coördinatenstelsel" })).toBeVisible();
  await user.click(screen.getByRole("button", { name: "Volgende" }));
  expect(onSubmit).not.toHaveBeenCalled();
});

test("a chosen system is forgotten when another file is chosen", async () => {
  const user = userEvent.setup();
  const onSubmit = setup();
  await user.upload(screen.getByLabelText("Bestand"), new File([geojson(2, false)], "a.geojson"));
  await screen.findByText("a.geojson · 2 putten gevonden");
  await user.click(screen.getByRole("combobox", { name: "Coördinatenstelsel" }));
  await user.click(screen.getByRole("option", { name: "WGS84 (EPSG:4326)" }));
  await user.upload(screen.getByLabelText("Bestand"), new File([geojson(2, false)], "b.geojson"));
  await screen.findByText("b.geojson · 2 putten gevonden");
  await user.click(screen.getByRole("button", { name: "Volgende" }));
  expect(onSubmit).not.toHaveBeenCalled();
  expect(screen.getByText("Kies het coördinatenstelsel van het bestand.")).toBeVisible();
});

test("a file that is not JSON still submits, so the server can say why", async () => {
  const user = userEvent.setup();
  const onSubmit = setup();
  const file = new File(["dit is geen json"], "kapot.geojson");
  await user.upload(screen.getByLabelText("Bestand"), file);
  expect(await screen.findByText("kapot.geojson")).toBeVisible();
  expect(screen.queryByText(/putten gevonden/)).toBeNull();
  await user.click(screen.getByRole("combobox", { name: "Coördinatenstelsel" }));
  await user.click(screen.getByRole("option", { name: "ETRS89 (EPSG:4258)" }));
  await user.click(screen.getByRole("button", { name: "Volgende" }));
  expect(onSubmit).toHaveBeenCalledWith({ file, srid: 4258 });
});

test("Volgende without a file does nothing but focus the drop zone", async () => {
  const user = userEvent.setup();
  const onSubmit = setup();
  await user.click(screen.getByRole("button", { name: "Volgende" }));
  expect(onSubmit).not.toHaveBeenCalled();
  expect(screen.getByLabelText("Bestand")).toHaveFocus();
});

test("the organization select shows only with more than one organization", async () => {
  const user = userEvent.setup();
  const onOrganizationChange = vi.fn();
  const organizations = [
    { id: "org-1", name: "Paddentrek Voorbeeldstad" },
    { id: "org-2", name: "Paddenwerkgroep Fictiefdorp" },
  ];
  setup({ organizations, onOrganizationChange });
  await user.click(screen.getByRole("combobox", { name: "Organisatie" }));
  await user.click(screen.getByRole("option", { name: "Paddenwerkgroep Fictiefdorp" }));
  expect(onOrganizationChange).toHaveBeenCalledWith("org-2");
});

test("no organization select with one organization, and the error shows above the button", () => {
  setup({
    organizations: [{ id: "org-1", name: "Paddentrek Voorbeeldstad" }],
    error: "Er ging iets mis.",
  });
  expect(screen.queryByRole("combobox", { name: "Organisatie" })).toBeNull();
  expect(screen.getByText("Er ging iets mis.")).toBeVisible();
});

test("issues show one line per row, and the note at 200", () => {
  const issues = Array.from({ length: 200 }, (_, i) => ({
    path: `features.${i}.id`,
    code: "missing_id",
  }));
  setup({ issues });
  expect(
    screen.getByText("Dit bestand is niet geïmporteerd. Pas het aan en probeer het opnieuw."),
  ).toBeVisible();
  expect(screen.getByText("Rij 1: geen putnummer (id).")).toBeVisible();
  expect(screen.getByText("Dit zijn de eerste 200 fouten.")).toBeVisible();
});

test("the file input is emptied after a pick, so the same file can be picked again", async () => {
  const user = userEvent.setup();
  setup();
  const input = screen.getByLabelText<HTMLInputElement>("Bestand");
  await user.upload(input, new File([geojson(2, true)], "putten.geojson"));
  await screen.findByText("putten.geojson · 2 putten gevonden");
  expect(input.value).toBe("");
});

test("onFileChange is called when a file is chosen", async () => {
  const user = userEvent.setup();
  const onFileChange = vi.fn();
  setup({ onFileChange });
  await user.upload(screen.getByLabelText("Bestand"), new File([geojson(2, true)], "a.geojson"));
  expect(onFileChange).toHaveBeenCalledTimes(1);
});
