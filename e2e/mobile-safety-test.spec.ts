import { expect, test } from "@playwright/test";
import { SAFETY_TEST } from "../packages/contracts/src/safety-test.ts";
import { newAddress } from "./helpers/mailpit.ts";
import { grantSafetyClearance } from "./helpers/safety.ts";
import { createSession } from "./helpers/session.ts";
import { createWorkingGroup, makeVolunteer } from "./helpers/working-groups.ts";

test("a new volunteer takes the safety test from Meer, also after being offline", async ({
  page,
  context,
}) => {
  const address = newAddress("safety");
  makeVolunteer(address, createWorkingGroup().id);
  await createSession(context, address);
  await page.goto("/app/");
  await page.getByRole("link", { name: "Meer" }).click();
  await page.getByRole("link", { name: "Veiligheidstoets" }).click();
  await expect(page).toHaveURL(/\/app\/more\/safety-test$/);
  await page.getByRole("button", { name: "Start de toets" }).click();

  const overlay = page.getByRole("dialog");
  await expect(overlay.getByRole("heading", { name: SAFETY_TEST.explanation.title })).toBeVisible();
  await overlay.getByRole("button", { name: "Verder" }).click();

  const [first] = SAFETY_TEST.questions;
  const wrong = first!.answers.find((answer) => answer.id !== first!.correctAnswerId)!;
  await overlay.getByRole("button", { name: wrong.text, exact: true }).click();
  await expect(overlay.getByText("Dat klopt niet. Lees deze stap nog eens:")).toBeVisible();
  await overlay.getByRole("button", { name: "Probeer opnieuw" }).click();
  for (const question of SAFETY_TEST.questions) {
    await expect(overlay.getByText(question.text)).toBeVisible();
    const right = question.answers.find((answer) => answer.id === question.correctAnswerId)!;
    await overlay.getByRole("button", { name: right.text, exact: true }).click();
  }

  for (const box of await overlay.getByRole("checkbox").all()) await box.click();
  await context.setOffline(true);
  await overlay.getByRole("button", { name: "Ik ga akkoord" }).click();
  await expect(
    overlay.getByText("Je bent offline. Probeer het opnieuw als je weer verbinding hebt."),
  ).toBeVisible();
  await context.setOffline(false);
  await overlay.getByRole("button", { name: "Ik ga akkoord" }).click();

  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.getByText(/^Gedaan op /)).toBeVisible();
  await expect(page).toHaveURL(/\/app\/more\/safety-test$/);
  // The test's own history entry is gone: one step back is Meer.
  await page.goBack();
  await expect(page).toHaveURL(/\/app\/more$/);
});

test("a volunteer with a clearance reads the explanation again", async ({ page, context }) => {
  const address = newAddress("cleared");
  makeVolunteer(address, createWorkingGroup().id);
  await createSession(context, address);
  await grantSafetyClearance(address);
  await page.goto("/app/more/safety-test");
  await expect(page.getByText(/^Gedaan op /)).toBeVisible();
  await page.getByRole("button", { name: "Lees de uitleg opnieuw" }).click();
  await expect(
    page.getByRole("dialog").getByRole("heading", { name: SAFETY_TEST.explanation.title }),
  ).toBeVisible();
  // The back gesture closes it and stays on the screen.
  await page.goBack();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page).toHaveURL(/\/app\/more\/safety-test$/);
});
