import { expect, type Locator, type Page } from "@playwright/test";

const MAP = "Kaart van putten en puttenroutes";

/** Opens the route's sheet on the Kaart tab through its card on Vanavond, and taps Start ronde. */
export async function tapStartRound(page: Page, route: string): Promise<void> {
  await page.goto("/app/");
  await page.getByRole("button").filter({ hasText: route }).click();
  await expect(page).toHaveURL(/\/app\/map\?transect=/);
  await expect(page.getByRole("region", { name: MAP })).toHaveAttribute("data-map-state", "idle", {
    timeout: 30_000,
  });
  await expect(page.getByRole("heading", { name: route })).toBeVisible();
  await page.getByRole("button", { name: "Start ronde" }).click();
}

/**
 * Starts a round on a route of three drains from the Kaart tab, past the location intro, and waits
 * for the round screen.
 */
export async function startRound(
  page: Page,
  route: string,
  location: "Toon mijn locatie" | "Niet nu" = "Niet nu",
): Promise<void> {
  await tapStartRound(page, route);
  await page.getByRole("button", { name: location }).click();
  await expect(page).toHaveURL(/\/app\/round\/[^/]+$/);
  await expect(page.getByText(/^Gestart om \d\d:\d\d · 0 van 3 putten$/)).toBeVisible({
    timeout: 15_000,
  });
}

export function row(page: Page, municipalId: string): Locator {
  return page
    .getByRole("listitem")
    .filter({ has: page.getByText(`Put ${municipalId}`, { exact: true }) });
}

/**
 * Taps Controleer on the drain's row and goes past the instruction when it shows: the drains are
 * all of one type, so only the round's first check shows it.
 */
export async function openCheck(page: Page, municipalId: string): Promise<void> {
  await row(page, municipalId).getByRole("button", { name: "Controleer" }).click();
  const question = page.getByText("Wat vond je in de put?");
  const instruction = page.getByText("Zo open je deze put");
  await expect(question.or(instruction)).toBeVisible();
  if (await instruction.isVisible()) await page.getByRole("button", { name: "Verder" }).click();
  await expect(question).toBeVisible();
}

export async function checkEmpty(page: Page, municipalId: string): Promise<void> {
  await openCheck(page, municipalId);
  await page.getByRole("button", { name: /^Leeg/ }).click();
  await expect(page.getByText(`Controle van put ${municipalId} is bewaard.`)).toBeVisible();
  await expect(row(page, municipalId)).toContainText("Leeg");
}
