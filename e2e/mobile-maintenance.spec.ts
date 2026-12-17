import { expect, test } from "@playwright/test";
import { maintenanceFiles } from "../infra/alwaysdata/src/maintenance-files.ts";
import {
  dockerAvailable,
  startMaintenanceServer,
  type MaintenanceServer,
} from "./helpers/maintenance-server.ts";
import { newAddress } from "./helpers/mailpit.ts";
import { createSession } from "./helpers/session.ts";
import { createWorkingGroup, makeVolunteer } from "./helpers/working-groups.ts";

test.describe("the maintenance site in Apache", () => {
  // CI's e2e job runs inside the Playwright container, which has no Docker daemon. There the
  // `.htaccess` is checked only by its text (infra/alwaysdata/src/maintenance-files.test.ts).
  test.skip(!dockerAvailable(), "Needs Docker for the Apache container.");

  let server: MaintenanceServer;

  test.beforeAll(async () => {
    test.setTimeout(120_000);
    server = await startMaintenanceServer();
  });

  test.afterAll(async () => {
    await server?.stop();
  });

  test("the maintenance site answers 503 JSON on /api and the page elsewhere", async ({
    request,
  }) => {
    const api = await request.get(`${server.origin}/api/health`);
    expect(api.status()).toBe(503);
    expect(api.headers()["retry-after"]).toBe("300");
    expect(api.headers()["cache-control"]).toContain("no-store");
    expect(api.headers()["content-type"]).toContain("application/json");
    expect(await api.json()).toMatchObject({ code: "maintenance" });

    // Field writes are POSTs.
    const write = await request.post(`${server.origin}/api/drain-checks`, { data: {} });
    expect(write.status()).toBe(503);
    expect(await write.json()).toMatchObject({ code: "maintenance" });

    const page = await request.get(`${server.origin}/app/kaart`);
    expect(page.status()).toBe(503);
    expect(page.headers()["retry-after"]).toBe("300");
    expect(page.headers()["cache-control"]).toContain("no-store");
    expect(page.headers()["content-type"]).toContain("text/html");
    expect(await page.text()).toContain("Momenteel verrichten we onderhoud.");
  });
});

test("an open app shows Onderhoud", async ({ page, context }) => {
  const json = (await maintenanceFiles()).find((file) => file.name === "maintenance.json");
  if (!json) throw new Error("maintenanceFiles() has no maintenance.json.");
  const address = newAddress("maintenance");
  makeVolunteer(address, createWorkingGroup().id);
  await createSession(context, address);
  await page.goto("/app/");
  await expect(page.getByRole("link", { name: "Meer" })).toBeVisible();
  await expect(page.getByText("Onderhoud")).toHaveCount(0);

  // From here on every request to /api gets the maintenance site's answer, as during maintenance.
  await page.route("**/api/**", (route) =>
    route.fulfill({
      status: 503,
      headers: { "retry-after": "300" },
      contentType: "application/json",
      body: json.content,
    }),
  );
  // Coming to the front makes the app ask the server again.
  await page.evaluate(() => {
    window.dispatchEvent(new Event("visibilitychange"));
    window.dispatchEvent(new Event("focus"));
  });
  await expect(page.getByRole("status").getByText("Onderhoud")).toBeVisible();
});
