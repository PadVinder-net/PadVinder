import { expect, test, type BrowserContext } from "@playwright/test";
import { runAdmin } from "./helpers/admin.ts";
import { confirmSession, deleteRoundAndChecks, readRound } from "./helpers/database.ts";
import { createDrainRoute, drainPoints, importDrains } from "./helpers/drains.ts";
import { newAddress, randomWord } from "./helpers/mailpit.ts";
import { checkEmpty, openCheck, startRound } from "./helpers/rounds.ts";
import { grantSafetyClearance } from "./helpers/safety.ts";
import { createSession } from "./helpers/session.ts";
import { createWorkingGroup, makeVolunteer } from "./helpers/working-groups.ts";

const FIXTURE = "e2e/fixtures/putten-e2e.geojson";

let admin: BrowserContext;

test.afterAll(async () => {
  await admin?.close();
});

test("a restore makes the phone send its checks again, once each", async ({
  browser,
  context,
  page,
}) => {
  const group = createWorkingGroup();
  admin = await browser.newContext();
  await createSession(admin, group.adminAddress);
  await confirmSession(admin);
  await importDrains(admin, group.organizationId, FIXTURE);
  const points = await drainPoints(admin, group.organizationId);
  const drains = ["E2E-1", "E2E-2", "E2E-3"].map((municipalId) => {
    const point = points.find((drain) => drain.municipalId === municipalId);
    if (!point) throw new Error(`No drain ${municipalId} in the organization.`);
    return point;
  });
  const route = `Route ${randomWord()}`;
  await createDrainRoute(admin, {
    organizationId: group.organizationId,
    workingGroupId: group.id,
    name: route,
    drains,
  });
  const volunteer = newAddress("herstel");
  makeVolunteer(volunteer, group.id);
  await createSession(context, volunteer);
  await grantSafetyClearance(volunteer);

  const backupTakenAt = new Date(Date.now() - 60 * 60 * 1000).toISOString();
  await startRound(page, route);
  const roundId = new URL(page.url()).pathname.split("/").pop()!;

  await checkEmpty(page, "E2E-1");
  await openCheck(page, "E2E-2");
  await page.getByRole("button", { name: /^Dieren/ }).click();
  await page
    .getByRole("group", { name: /^gewone pad$/i })
    .getByRole("button", { name: "+1 levend" })
    .click();
  await page.getByRole("button", { name: "Bewaar" }).click();
  await expect(page.getByText("Controle van put E2E-2 is bewaard.")).toBeVisible();
  await openCheck(page, "E2E-3");
  await page.getByRole("button", { name: /^Niet gelukt/ }).click();
  await page.getByRole("radio", { name: "Rooster zit vast" }).click();
  await page.getByRole("button", { name: "Bewaar" }).click();
  await expect(page).toHaveURL(/\/summary$/);
  await page.getByRole("button", { name: "Bevestig" }).click();
  await expect(page.getByText("Je ronde is gestopt.")).toBeVisible();

  // The stop has reached the server, so every write of the round sits in the kept log.
  await expect
    .poll(async () => (await readRound(roundId)).round?.endedAt ?? null, { timeout: 15_000 })
    .not.toBeNull();
  const before = await readRound(roundId);
  expect(before.checks).toHaveLength(3);

  // What a restore from a backup taken before the round would have lost.
  await deleteRoundAndChecks(
    roundId,
    before.checks.map((check) => check.id),
  );
  runAdmin("mark-restored", "--backup-taken-at", backupTakenAt);

  // The replayed checks wait until the bar has been seen, so a fast replay cannot hide it.
  let release!: () => void;
  const released = new Promise<void>((resolve) => (release = resolve));
  await page.route("**/api/drain-checks", async (request) => {
    await released;
    await request.continue();
  });

  await page.reload();
  const bar = page.getByRole("status").filter({ hasText: "3 controles opnieuw versturen" });
  await expect(bar).toBeVisible({ timeout: 15_000 });
  release();
  await expect(page.getByRole("status").filter({ hasText: "opnieuw versturen" })).toHaveCount(0, {
    timeout: 15_000,
  });

  // The stop comes last, after the bar has no checks left to count.
  await expect.poll(() => readRound(roundId), { timeout: 15_000 }).toEqual(before);
});
