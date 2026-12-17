import { expect, test } from "@playwright/test";
import { mapFixtureDrains } from "../packages/ui/src/components/map/fixtures.ts";

declare global {
  interface Window {
    padvinderDevMap: { project(position: [number, number]): { x: number; y: number } };
  }
}

test("the dev map page shows the map with its legend and attribution", async ({ page }) => {
  await page.goto("/dev/map");
  await expect(page.locator('[data-map-state="idle"]')).toBeVisible({ timeout: 30_000 });
  await expect(page.getByRole("list", { name: "Legenda" })).toContainText("Rondje Noord · 1,1 km");
  await page.getByRole("button", { name: /Data from OpenStreetMap/ }).click();
  const sources = page.getByRole("dialog", { name: "Bronnen van de kaart" });
  await expect(sources.getByRole("link", { name: "OpenStreetMap" })).toHaveAttribute(
    "href",
    "https://www.openstreetmap.org/copyright",
  );
});

test("with MAP_STYLE=fixture nothing is asked of OpenFreeMap", async ({ page }) => {
  test.skip(process.env.MAP_STYLE !== "fixture", "Only with the fixture (as in CI).");
  const hosts: string[] = [];
  page.on("request", (request) => hosts.push(new URL(request.url()).host));
  await page.goto("/dev/map");
  await expect(page.locator('[data-map-state="idle"]')).toBeVisible({ timeout: 30_000 });
  expect(hosts.filter((host) => host.endsWith("openfreemap.org"))).toEqual([]);
});

test("clicking a drain selects it", async ({ page }) => {
  await page.goto("/dev/map");
  await expect(page.locator('[data-map-state="idle"]')).toBeVisible({ timeout: 30_000 });
  const drain = mapFixtureDrains[0]!;
  const point = await page.evaluate(
    ([longitude, latitude]) => window.padvinderDevMap.project([longitude!, latitude!]),
    [drain.position.longitude, drain.position.latitude],
  );
  const box = (await page.locator("canvas.maplibregl-canvas").boundingBox())!;
  await page.mouse.click(box.x + point.x, box.y + point.y);
  await expect(page.getByText(`Geselecteerd: drain ${drain.id}`)).toBeVisible();
});
