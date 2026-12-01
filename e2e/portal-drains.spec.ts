import { expect, test } from "@playwright/test";
import { confirmSession } from "./helpers/database.ts";
import { readMail } from "./helpers/mailpit.ts";
import { createSession } from "./helpers/session.ts";
import { createWorkingGroup, makeCoordinator } from "./helpers/working-groups.ts";
import { newAddress } from "./helpers/mailpit.ts";

// The five drains of the fixture are made up, in WGS84, near named ways of the recorded street
// network; the seed stores the cells they need, so the worker never calls Overpass.
const FIXTURE = "e2e/fixtures/putten-e2e.geojson";

test("an admin imports drains through the four steps and finds them on the drains page", async ({
  page,
  context,
}) => {
  const group = createWorkingGroup();
  await createSession(context, group.adminAddress);
  await confirmSession(context);

  await page.goto(`/drains?organization=${group.organizationId}`);
  await expect(page.locator('[data-map-state="idle"]')).toBeVisible({ timeout: 30_000 });

  await page.goto(`/drains/import?organization=${group.organizationId}`);
  await page.getByLabel("Bestand").setInputFiles(FIXTURE);
  await expect(page.getByText("putten-e2e.geojson · 5 putten gevonden")).toBeVisible();
  await page.getByRole("button", { name: "Volgende" }).click();
  await expect(page.getByText("Kies het coördinatenstelsel van het bestand.")).toBeVisible();
  await page.getByRole("combobox", { name: "Coördinatenstelsel" }).click();
  await page.getByRole("option", { name: "WGS84 (EPSG:4326)" }).click();
  await page.getByRole("button", { name: "Volgende" }).click();

  await expect(page).toHaveURL(/\/drains\/imports\/[0-9a-f-]{36}$/);
  await expect(page.getByRole("radio", { name: "5 nieuw" })).toBeVisible({ timeout: 60_000 });
  const mail = await readMail(group.adminAddress, "Het overzicht van je import staat klaar");
  expect(mail.text).toContain(new URL(page.url()).pathname);

  await page.getByRole("button", { name: "Importeer" }).click();
  await expect(page.getByRole("alertdialog")).toContainText(
    "Er komen 5 nieuwe putten bij. Dit kun je niet ongedaan maken.",
  );
  await page.getByRole("alertdialog").getByRole("button", { name: "Importeer" }).click();
  await expect(page.getByText("De putten zijn geïmporteerd.")).toBeVisible();

  await page.getByRole("link", { name: "Bekijk de putten" }).click();
  await expect(page.getByText("5 putten")).toBeVisible();
  await page.getByRole("row", { name: /E2E-1/ }).click();
  await expect(page).toHaveURL(/\/drains\/[0-9a-f-]{36}\?organization=/);
  await expect(page.locator(".maplibregl-popup")).toContainText("E2E-1");

  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download putten" }).click();
  expect((await download).suggestedFilename()).toMatch(
    /^putten-organisatie-[a-z]+-\d{4}-\d{2}-\d{2}\.csv$/,
  );
});

test("a coordinator sees the drains but cannot import", async ({ page, context }) => {
  const group = createWorkingGroup();
  const address = newAddress("coordinator");
  makeCoordinator(address, group.id);
  await createSession(context, address);

  await page.goto("/");
  await expect(page.getByRole("navigation", { name: "Beheer" })).toContainText("Putten");
  await page
    .getByRole("navigation", { name: "Beheer" })
    .getByRole("link", { name: "Putten" })
    .click();
  await expect(page).toHaveURL(/\/drains/);
  await expect(page.getByRole("heading", { name: "Putten" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Importeer putten" })).toHaveCount(0);

  await page.goto(`/drains/import?organization=${group.organizationId}`);
  await expect(page.getByRole("heading", { name: "Deze pagina bestaat niet" })).toBeVisible();
  await expect(page.getByLabel("Bestand")).toHaveCount(0);
});
