import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import { confirmSession } from "./helpers/database.ts";
import { createDrainRoute, drainPoints, drainsOf, importDrains } from "./helpers/drains.ts";
import { newAddress, randomWord } from "./helpers/mailpit.ts";
import { clickMapAt } from "./helpers/map.ts";
import { createSession } from "./helpers/session.ts";
import {
  createWorkingGroup,
  makeVolunteer,
  type TestWorkingGroup,
} from "./helpers/working-groups.ts";

// Five made-up drains inside the seeded street cells; E2E-1 and E2E-2 lie close together.
const FIXTURE = "e2e/fixtures/putten-e2e.geojson";
const MAP = "Kaart van putten en puttenroutes";
const [E2E_1, E2E_2, E2E_3] = drainsOf(FIXTURE);

const DENIED =
  "PadVinder mag je locatie niet gebruiken. Zet locatie aan voor PadVinder in de instellingen van je telefoon.";

let group: TestWorkingGroup;
let admin: BrowserContext;

test.beforeAll(async ({ browser }) => {
  group = createWorkingGroup();
  admin = await browser.newContext();
  await createSession(admin, group.adminAddress);
  await confirmSession(admin);
  await importDrains(admin, group.organizationId, FIXTURE);
});

test.afterAll(async () => {
  await admin?.close();
});

test.beforeEach(async ({ page, context }) => {
  const volunteer = newAddress("vrijwilliger");
  makeVolunteer(volunteer, group.id);
  await createSession(context, volunteer);
  await page.goto("/app/map");
  await expect(page.getByRole("region", { name: MAP })).toHaveAttribute("data-map-state", "idle", {
    timeout: 30_000,
  });
});

/** The map's center, through the dev server's handle. */
async function mapCenter(page: Page): Promise<{ lng: number; lat: number }> {
  return page.evaluate((label) => {
    const maps = (
      window as unknown as {
        padvinderMaps?: Record<string, { getCenter(): { lng: number; lat: number } }>;
      }
    ).padvinderMaps;
    const map = maps?.[label];
    if (!map) throw new Error(`No dev handle for the map "${label}".`);
    const { lng, lat } = map.getCenter();
    return { lng, lat };
  }, MAP);
}

async function expectCenteredOn(
  page: Page,
  position: { longitude: number; latitude: number },
): Promise<void> {
  await expect
    .poll(
      async () => {
        const center = await mapCenter(page);
        return Math.max(
          Math.abs(center.lng - position.longitude),
          Math.abs(center.lat - position.latitude),
        );
      },
      { timeout: 10_000 },
    )
    .toBeLessThan(0.0005);
}

test("a volunteer taps a drain, and a new route shows without a reload", async ({ page }) => {
  const bar = page.getByText("Je werkgroepen hebben nog geen puttenroutes.");
  await expect(bar).toBeVisible();
  await clickMapAt(page, MAP, E2E_1!);
  await expect(page.getByRole("heading", { name: "Put E2E-1" })).toBeVisible();
  await expect(page.getByText("Type: kolk 300x500")).toBeVisible();

  const points = await drainPoints(admin, group.organizationId);
  const byNumber = (municipalId: string) => {
    const point = points.find((drain) => drain.municipalId === municipalId);
    if (!point) throw new Error(`No drain ${municipalId} in the organization.`);
    return point;
  };
  const name = `Route ${randomWord()}`;
  await createDrainRoute(admin, {
    organizationId: group.organizationId,
    workingGroupId: group.id,
    name,
    drains: [byNumber("E2E-1"), byNumber("E2E-2")],
  });

  // The live event `transects-changed` refetches the map; nothing reloads the page.
  await expect(bar).toBeHidden({ timeout: 15_000 });
  const routeButton = page.getByRole("button", { name: `${name} · ${group.name}` });
  await expect(routeButton).toBeVisible({ timeout: 15_000 });
  await routeButton.click();
  await expect(page.getByRole("heading", { name })).toBeVisible();
  await expect(page.getByText(`Puttenroute · ${group.name}`)).toBeVisible();
  await expect(page.getByText(/^2 putten · /)).toBeVisible();
});

test("Mijn locatie with a granted position shows the dot after the intro", async ({
  page,
  context,
}) => {
  await context.grantPermissions(["geolocation"]);
  await context.setGeolocation({
    longitude: E2E_3!.longitude,
    latitude: E2E_3!.latitude,
    accuracy: 20,
  });

  await page.getByRole("button", { name: "Mijn locatie" }).click();
  await page.getByRole("button", { name: "Toon mijn locatie" }).click();
  await expect(page.getByRole("button", { name: "Mijn locatie" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expectCenteredOn(page, E2E_3!);
});

test("a refused location says so, and the next tap asks again", async ({ page, context }) => {
  // No grant: Chromium in Playwright refuses a request that was not granted.
  await page.getByRole("button", { name: "Mijn locatie" }).click();
  await page.getByRole("button", { name: "Toon mijn locatie" }).click();
  const notice = page.getByRole("status").filter({ hasText: DENIED });
  await expect(notice).toBeVisible();
  await expect(page.getByRole("button", { name: "Mijn locatie" })).toHaveAttribute(
    "aria-pressed",
    "false",
  );
  await notice.getByRole("button", { name: "Sluit" }).click();
  await expect(notice).toBeHidden();

  await context.grantPermissions(["geolocation"]);
  await context.setGeolocation({
    longitude: E2E_2!.longitude,
    latitude: E2E_2!.latitude,
    accuracy: 20,
  });
  await page.getByRole("button", { name: "Mijn locatie" }).click();
  await expect(page.getByRole("button", { name: "Toon mijn locatie" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Mijn locatie" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
});

test("the connection bar pushes the map down, not under the tab bar", async ({ page, context }) => {
  await context.setOffline(true);
  await expect(page.getByRole("status")).toContainText("Offline");

  const tabBar = await page.getByRole("navigation", { name: "Hoofdmenu" }).boundingBox();
  // The bar's height reaches the map through a ResizeObserver: poll until the map has shrunk.
  await expect(async () => {
    const button = await page.getByRole("button", { name: "Mijn locatie" }).boundingBox();
    expect(button!.y + button!.height).toBeLessThanOrEqual(tabBar!.y);
  }).toPass();
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0);
  await context.setOffline(false);
});

test("switching tabs and back keeps the drain's sheet open", async ({ page }) => {
  await clickMapAt(page, MAP, E2E_1!);
  const heading = page.getByRole("heading", { name: "Put E2E-1" });
  await expect(heading).toBeVisible();

  const tabs = page.getByRole("navigation", { name: "Hoofdmenu" });
  await tabs.getByRole("link", { name: "Vanavond" }).click();
  await expect(heading).toBeHidden();
  await tabs.getByRole("link", { name: "Kaart" }).click();
  await expect(heading).toBeVisible();

  // Closed before leaving, it stays closed when coming back.
  await page.getByRole("button", { name: "Sluit" }).click();
  await expect(heading).toBeHidden();
  await tabs.getByRole("link", { name: "Vanavond" }).click();
  await tabs.getByRole("link", { name: "Kaart" }).click();
  await expect(page.getByRole("region", { name: MAP })).toBeVisible();
  await expect(heading).toBeHidden();
});
