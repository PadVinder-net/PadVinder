import { expect, test, type BrowserContext, type Locator, type Page } from "@playwright/test";
import { SAFETY_TEST } from "../packages/contracts/src/safety-test.ts";
import { confirmSession } from "./helpers/database.ts";
import { createDrainRoute, drainPoints, drainsOf, importDrains } from "./helpers/drains.ts";
import { newAddress, randomWord } from "./helpers/mailpit.ts";
import { grantSafetyClearance } from "./helpers/safety.ts";
import { createSession } from "./helpers/session.ts";
import {
  createWorkingGroup,
  makeVolunteer,
  type TestWorkingGroup,
} from "./helpers/working-groups.ts";

const FIXTURE = "e2e/fixtures/putten-e2e.geojson";
const MAP = "Kaart van putten en puttenroutes";
const [, , E2E_3] = drainsOf(FIXTURE);

let group: TestWorkingGroup;
let admin: BrowserContext;
let drains: { id: string; longitude: number; latitude: number }[];

test.beforeAll(async ({ browser }) => {
  group = createWorkingGroup();
  admin = await browser.newContext();
  await createSession(admin, group.adminAddress);
  await confirmSession(admin);
  await importDrains(admin, group.organizationId, FIXTURE);
  const points = await drainPoints(admin, group.organizationId);
  drains = ["E2E-1", "E2E-2", "E2E-3"].map((municipalId) => {
    const point = points.find((drain) => drain.municipalId === municipalId);
    if (!point) throw new Error(`No drain ${municipalId} in the organization.`);
    return point;
  });
});

test.afterAll(async () => {
  await admin?.close();
});

let route: string;
let volunteer: string;

// A route of its own per test, so a round left running by one test never decides the status of
// another's route; a new volunteer per test, with no round running yet.
test.beforeEach(async ({ context }) => {
  route = `Route ${randomWord()}`;
  await createDrainRoute(admin, {
    organizationId: group.organizationId,
    workingGroupId: group.id,
    name: route,
    drains,
  });
  volunteer = newAddress("ronde");
  makeVolunteer(volunteer, group.id);
  await createSession(context, volunteer);
});

/** Opens the route's sheet on the Kaart tab through its card on Vanavond, and taps Start ronde. */
async function tapStartRound(page: Page): Promise<void> {
  await page.goto("/app/");
  await page.getByRole("button").filter({ hasText: route }).click();
  await expect(page).toHaveURL(/\/app\/map\?transect=/);
  await expect(page.getByRole("region", { name: MAP })).toHaveAttribute("data-map-state", "idle", {
    timeout: 30_000,
  });
  await expect(page.getByRole("heading", { name: route })).toBeVisible();
  await page.getByRole("button", { name: "Start ronde" }).click();
}

/** Starts a round from the Kaart tab, past the location intro, and waits for the round screen. */
async function startRound(page: Page, location: "Toon mijn locatie" | "Niet nu" = "Niet nu") {
  await tapStartRound(page);
  await page.getByRole("button", { name: location }).click();
  await expect(page).toHaveURL(/\/app\/round\/[^/]+$/);
  await expect(page.getByText(/^Gestart om \d\d:\d\d · 0 van 3 putten$/)).toBeVisible({
    timeout: 15_000,
  });
}

function row(page: Page, municipalId: string): Locator {
  return page
    .getByRole("listitem")
    .filter({ has: page.getByText(`Put ${municipalId}`, { exact: true }) });
}

/**
 * Taps Controleer on the drain's row and goes past the instruction when it shows: the drains are
 * all of one type, so only the round's first check shows it.
 */
async function openCheck(page: Page, municipalId: string): Promise<void> {
  await row(page, municipalId).getByRole("button", { name: "Controleer" }).click();
  const question = page.getByText("Wat vond je in de put?");
  const instruction = page.getByText("Zo open je deze put");
  await expect(question.or(instruction)).toBeVisible();
  if (await instruction.isVisible()) await page.getByRole("button", { name: "Verder" }).click();
  await expect(question).toBeVisible();
}

async function checkEmpty(page: Page, municipalId: string): Promise<void> {
  await openCheck(page, municipalId);
  await page.getByRole("button", { name: /^Leeg/ }).click();
  await expect(page.getByText(`Controle van put ${municipalId} is bewaard.`)).toBeVisible();
  await expect(row(page, municipalId)).toContainText("Leeg");
}

test("the test from the action sheet goes on to the round", async ({ page }) => {
  await tapStartRound(page);
  await page.getByRole("button", { name: "Start de toets" }).click();

  const overlay = page.getByRole("dialog");
  await expect(overlay.getByRole("heading", { name: SAFETY_TEST.explanation.title })).toBeVisible();
  await overlay.getByRole("button", { name: "Verder" }).click();
  for (const question of SAFETY_TEST.questions) {
    await expect(overlay.getByText(question.text)).toBeVisible();
    const right = question.answers.find((answer) => answer.id === question.correctAnswerId)!;
    await overlay.getByRole("button", { name: right.text, exact: true }).click();
  }
  for (const box of await overlay.getByRole("checkbox").all()) await box.click();
  await overlay.getByRole("button", { name: "Ik ga akkoord" }).click();

  await page.getByRole("button", { name: "Niet nu" }).click();
  await expect(page).toHaveURL(/\/app\/round\/[^/]+$/);
  await expect(page.getByText(/^Gestart om \d\d:\d\d · 0 van 3 putten$/)).toBeVisible({
    timeout: 15_000,
  });
});

test("a round with Leeg, Dieren and Niet gelukt", async ({ page, context }) => {
  await grantSafetyClearance(volunteer);
  await context.grantPermissions(["geolocation"]);
  await context.setGeolocation({
    longitude: E2E_3!.longitude,
    latitude: E2E_3!.latitude,
    accuracy: 10,
  });
  await startRound(page, "Toon mijn locatie");

  await checkEmpty(page, "E2E-1");

  await openCheck(page, "E2E-2");
  await page.getByRole("button", { name: /^Dieren/ }).click();
  const toad = page.getByRole("group", { name: /^gewone pad$/i });
  await toad.getByRole("button", { name: "+1 levend" }).click();
  await toad.getByRole("button", { name: "Een levend erbij" }).click();
  await toad.getByRole("button", { name: "+1 dood" }).click();
  await page.getByRole("button", { name: "Bewaar" }).click();
  await expect(page.getByText("Controle van put E2E-2 is bewaard.")).toBeVisible();
  await expect(row(page, "E2E-2")).toContainText("2 levend, 1 dood");

  await openCheck(page, "E2E-3");
  await page.getByRole("button", { name: /^Niet gelukt/ }).click();
  await page.getByRole("radio", { name: "Rooster zit vast" }).click();
  await page.getByRole("button", { name: "Bewaar" }).click();
  await expect(page.getByText("Controle van put E2E-3 is bewaard.")).toBeVisible();

  // The last drain of the route: the summary opens by itself.
  await expect(page).toHaveURL(/\/summary$/);
  await expect(page.getByText(/^Je hebt alle putten gecontroleerd\./)).toBeVisible();
  const animals = page.getByRole("region", { name: "Dieren per soort" });
  await expect(animals).toContainText("2 levend, 1 dood");
  await expect(animals).toContainText("in 1 put, 2 levend, 1 dood");
  for (const label of ["Leeg", "Niet gelukt"]) {
    await expect(
      page.getByRole("listitem").filter({ hasText: new RegExp(`^${label}\\s*1 put$`) }),
    ).toHaveCount(1);
  }
  await page.getByRole("button", { name: "Bekijk alle controles (3)" }).click();
  await expect(row(page, "E2E-3")).toContainText("Rooster zit vast");
  // Every drain has a check: the summary leaves out "Nog niet gecontroleerd: 0".
  await expect(page.getByText(/Nog niet gecontroleerd/)).toHaveCount(0);
  await page.getByRole("button", { name: "Bevestig" }).click();
  await expect(page.getByText("Je ronde is gestopt.")).toBeVisible();

  await expect(page).toHaveURL(/\/app\/?$/);
  await expect(page.getByRole("heading", { name: "Vanavond" })).toBeVisible();
  const card = page.getByRole("button").filter({ hasText: route });
  await expect(card).toContainText("Net gecontroleerd", { timeout: 15_000 });
});

test("a reload during the round reopens it", async ({ page }) => {
  await grantSafetyClearance(volunteer);
  await startRound(page);
  await checkEmpty(page, "E2E-1");
  await expect(page.getByText(/^Gestart om \d\d:\d\d · 1 van 3 putten$/)).toBeVisible();

  await page.reload();
  await expect(page).toHaveURL(/\/app\/round\/[^/]+$/);
  await expect(page.getByText(/^Gestart om \d\d:\d\d · 1 van 3 putten$/)).toBeVisible({
    timeout: 15_000,
  });
  await expect(row(page, "E2E-1")).toContainText("Leeg");
});

test("a check made offline arrives when the network is back", async ({ page, context }) => {
  await grantSafetyClearance(volunteer);
  // `startRound` waits for the round's answer, so its start has reached the server.
  await startRound(page);

  await context.setOffline(true);
  await checkEmpty(page, "E2E-1");
  const bar = page.getByRole("status").filter({ hasText: "Offline" });
  await expect(bar).toContainText("1 controle nog te versturen");

  await context.setOffline(false);
  await expect(bar).toHaveCount(0, { timeout: 15_000 });
  await expect(page.getByRole("status").filter({ hasText: "Versturen…" })).toHaveCount(0, {
    timeout: 15_000,
  });

  await page.reload();
  await expect(page.getByText(/^Gestart om \d\d:\d\d · 1 van 3 putten$/)).toBeVisible({
    timeout: 15_000,
  });
  await expect(row(page, "E2E-1")).toContainText("Leeg");
});

test("a change within 24 hours", async ({ page }) => {
  await grantSafetyClearance(volunteer);
  await startRound(page);
  await checkEmpty(page, "E2E-1");

  await row(page, "E2E-1")
    .getByRole("button", { name: "Wijzig je controle van put E2E-1" })
    .click();
  await expect(page.getByRole("heading", { name: "Put E2E-1" })).toBeVisible();
  await page.getByRole("button", { name: /^Dieren/ }).click();
  await page
    .getByRole("group", { name: /^gewone pad$/i })
    .getByRole("button", { name: "+1 dood" })
    .click();
  await page.getByRole("button", { name: "Bewaar" }).click();
  await expect(page.getByText("Controle van put E2E-1 is gewijzigd.")).toBeVisible();
  await expect(row(page, "E2E-1")).toContainText("1 dood");
});
