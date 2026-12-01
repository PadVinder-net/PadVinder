import { expect, test } from "@playwright/test";
import { confirmSession } from "./helpers/database.ts";
import { drainsOf, importDrains } from "./helpers/drains.ts";
import { clickMapAt } from "./helpers/map.ts";
import { randomWord } from "./helpers/mailpit.ts";
import { createSession } from "./helpers/session.ts";
import { addWorkingGroup, createWorkingGroup } from "./helpers/working-groups.ts";

// Five made-up drains inside the seeded street cells; E2E-1 and E2E-2 lie close together.
const FIXTURE = "e2e/fixtures/putten-e2e.geojson";
const MAP = "Kaart van het traject";

test("an admin draws a drain route along two drains and saves it", async ({ page, context }) => {
  const group = createWorkingGroup();
  await createSession(context, group.adminAddress);
  await confirmSession(context);
  await importDrains(context, group.organizationId, FIXTURE);
  const [first, second] = drainsOf(FIXTURE);

  await page.goto(`/transects/new?organization=${group.organizationId}`);
  await expect(page.getByRole("heading", { level: 1, name: "Nieuw traject" })).toBeVisible();
  await expect(page.locator('[data-route-editor="ready"]')).toBeVisible({ timeout: 30_000 });
  await clickMapAt(page, MAP, first!);
  await clickMapAt(page, MAP, second!);

  const onTransect = page.getByRole("list", { name: /Putten op dit traject/ });
  await expect(onTransect).toContainText("E2E-1");
  await expect(onTransect).toContainText("E2E-2");
  await page.screenshot({ path: `${process.env.E2E_SHOTS ?? "test-results"}/transect-drawn.png` });

  const name = `e2e-traject ${randomWord()}`;
  await page.getByLabel("Naam").fill(name);
  await page.getByRole("button", { name: "Bewaar" }).click();
  await expect(page).toHaveURL(/\/transects\/[0-9a-f-]{36}$/);
  await expect(page.getByRole("heading", { level: 1, name })).toBeVisible();
  await expect(
    page.getByText(new RegExp(`^Puttenroute · ${group.name} · \\d+ putten · .+ · Actief ✓$`)),
  ).toBeVisible();

  await page.getByRole("link", { name: "Wijzig" }).click();
  await expect(page.locator('[data-route-editor="ready"]')).toBeVisible({ timeout: 30_000 });
  await page.getByRole("button", { name: "Ongedaan maken" }).click();
  // One point is no line, so no drain is on it and the list is gone.
  await expect(onTransect).toHaveCount(0);
  await page.getByRole("button", { name: "Annuleer" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Gooi weg" }).click();
  await expect(page.getByRole("list", { name: /Putten op dit traject/ })).toContainText("E2E-2");
});

test("the coordinator of another group sees the transect without Wijzig", async ({
  page,
  context,
  browser,
}) => {
  const group = createWorkingGroup();
  const other = addWorkingGroup(group.organizationId);
  await createSession(context, group.adminAddress);
  await confirmSession(context);
  await importDrains(context, group.organizationId, FIXTURE);
  const [first, second] = drainsOf(FIXTURE);

  await page.goto(`/transects/new?organization=${group.organizationId}`);
  await expect(page.locator('[data-route-editor="ready"]')).toBeVisible({ timeout: 30_000 });
  await clickMapAt(page, MAP, first!);
  await clickMapAt(page, MAP, second!);
  const name = `e2e-traject ${randomWord()}`;
  await page.getByLabel("Naam").fill(name);
  await page.getByRole("combobox", { name: "Werkgroep" }).click();
  await page.getByRole("option", { name: group.name }).click();
  await page.getByRole("button", { name: "Bewaar" }).click();
  await expect(page).toHaveURL(/\/transects\/[0-9a-f-]{36}$/);

  const otherContext = await browser.newContext({ baseURL: page.url().split("/transects")[0] });
  try {
    await createSession(otherContext, other.coordinatorAddress);
    const otherPage = await otherContext.newPage();
    await otherPage.goto(`/transects?organization=${group.organizationId}`);
    await otherPage.getByRole("row", { name: new RegExp(name) }).click();
    await expect(otherPage.getByRole("heading", { level: 1, name })).toBeVisible();
    await expect(otherPage.getByRole("link", { name: "Wijzig" })).toHaveCount(0);
  } finally {
    await otherContext.close();
  }
});
