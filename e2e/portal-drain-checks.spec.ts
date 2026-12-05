import { expect, test, type BrowserContext } from "@playwright/test";
import { newId } from "../apps/mobile/src/lib/new-id.ts";
import { SAFETY_TEST } from "../packages/contracts/src/safety-test.ts";
import { confirmSession } from "./helpers/database.ts";
import { createDrainRoute, drainPoints, importDrains } from "./helpers/drains.ts";
import { newAddress, randomWord } from "./helpers/mailpit.ts";
import { createSession } from "./helpers/session.ts";
import { createWorkingGroup, makeVolunteer } from "./helpers/working-groups.ts";

// Five made-up drains inside the seeded street cells.
const FIXTURE = "e2e/fixtures/putten-e2e.geojson";

function mobileOrigin(): string {
  const port = process.env.MOBILE_PORT;
  if (!port) throw new Error("MOBILE_PORT is not set. Run scripts/setup-workspace.sh.");
  return `http://localhost:${port}`;
}

/** Sends a field write as the app does; `context.request` sends no Origin, so it is set. */
async function postAsApp(context: BrowserContext, path: string, data: object): Promise<void> {
  const origin = mobileOrigin();
  const response = await context.request.post(`${origin}${path}`, { headers: { origin }, data });
  if (!response.ok()) {
    throw new Error(`POST ${path} failed with ${response.status()}: ${await response.text()}`);
  }
}

test("an admin sees a volunteer's check on Putten, in the filter and on the drain's page", async ({
  page,
  context,
  browser,
}) => {
  const group = createWorkingGroup();
  await createSession(context, group.adminAddress);
  // Only the import and the route need the confirmation; viewing drains and their checks needs none.
  await confirmSession(context);
  await importDrains(context, group.organizationId, FIXTURE);
  const points = await drainPoints(context, group.organizationId);
  const byNumber = (municipalId: string) => {
    const point = points.find((drain) => drain.municipalId === municipalId);
    if (!point) throw new Error(`No drain ${municipalId} in the organization.`);
    return point;
  };
  await createDrainRoute(context, {
    organizationId: group.organizationId,
    workingGroupId: group.id,
    name: `Route ${randomWord()}`,
    drains: [byNumber("E2E-1"), byNumber("E2E-2")],
  });

  const volunteerName = `Vera ${randomWord()}`;
  const volunteerAddress = newAddress("vrijwilliger");
  makeVolunteer(volunteerAddress, group.id);
  const volunteer = await browser.newContext();
  try {
    await createSession(volunteer, volunteerAddress, { name: volunteerName });
    await postAsApp(volunteer, "/api/safety-clearances", {
      id: newId(),
      testVersion: SAFETY_TEST.version,
      passedAt: new Date().toISOString(),
      answers: SAFETY_TEST.questions.map((question) => ({
        questionId: question.id,
        answerId: question.correctAnswerId,
      })),
    });
    await postAsApp(volunteer, "/api/drain-checks", {
      id: newId(),
      drainId: byNumber("E2E-1").id,
      roundId: null,
      observedAt: new Date().toISOString(),
      location: null,
      outcome: "empty",
      failureReason: null,
      failureText: null,
      note: null,
      animals: [],
    });
  } finally {
    await volunteer.close();
  }

  await page.goto(`/drains?organization=${group.organizationId}`);
  await expect(page.getByRole("row", { name: /E2E-1/ })).toContainText("Net gecontroleerd");
  await expect(page.getByRole("row", { name: /E2E-2/ })).toContainText("Aan de beurt");

  await page.getByRole("radio", { name: "Aan de beurt" }).click();
  await expect(page).toHaveURL(/[?&]filter=due/);
  await expect(page.getByRole("row", { name: /E2E-2/ })).toBeVisible();
  await expect(page.getByRole("row", { name: /E2E-1/ })).toBeHidden();

  await page.getByRole("radio", { name: "Alles" }).click();
  await page.getByRole("row", { name: /E2E-1/ }).click();
  await expect(page).toHaveURL(new RegExp(`/drains/${byNumber("E2E-1").id}$`));
  await expect(page.getByRole("heading", { level: 1, name: "Put E2E-1" })).toBeVisible();
  const checks = page.getByRole("region", { name: "Controles" });
  await expect(
    checks.getByRole("row", { name: new RegExp(`${volunteerName}.*Leeg`) }),
  ).toBeVisible();

  await page
    .getByRole("navigation", { name: "Kruimelpad" })
    .getByRole("link", { name: "Putten" })
    .click();
  await expect(page).toHaveURL(/\/drains(\?|$)/);
  await expect(page.getByRole("heading", { level: 1, name: "Putten" })).toBeVisible();
});
