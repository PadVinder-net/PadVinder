import { devices, expect, test } from "@playwright/test";
import { newAddress, randomWord } from "./helpers/mailpit.ts";
import { confirmSession } from "./helpers/database.ts";
import { createSession } from "./helpers/session.ts";
import { addWorkingGroup, createWorkingGroup, makeVolunteer } from "./helpers/working-groups.ts";

test("an admin sets a WhatsApp group, and only that group's volunteer sees it in the app", async ({
  browser,
}) => {
  const group = createWorkingGroup();
  const otherGroup = addWorkingGroup(group.organizationId);
  const volunteer = newAddress("vrijwilliger");
  const otherVolunteer = newAddress("vrijwilliger");
  makeVolunteer(volunteer, group.id);
  makeVolunteer(otherVolunteer, otherGroup.id);
  const link = `https://chat.whatsapp.com/E2e${randomWord()}`;

  const portal = await browser.newContext({
    ...devices["Desktop Chrome"],
    viewport: { width: 1280, height: 800 },
    baseURL: `http://localhost:${process.env.PORTAL_PORT}`,
  });
  const page = await portal.newPage();
  await createSession(portal, group.adminAddress, { name: "Bram Beheer" });
  await confirmSession(portal);
  await page.goto(`/working-groups/${group.id}`);
  await page.getByRole("button", { name: "Wijzig" }).click();
  await page.getByLabel("WhatsApp-groep").fill(link);
  await page.getByRole("button", { name: "Bewaar" }).click();
  await expect(page.getByText(`Werkgroep ${group.name} is gewijzigd.`)).toBeVisible();
  await expect(page.getByText("WhatsApp-groep:")).toBeVisible();

  const phone = await browser.newContext({
    ...devices["Pixel 7"],
    baseURL: `http://localhost:${process.env.MOBILE_PORT}`,
  });
  const phonePage = await phone.newPage();
  await createSession(phone, volunteer);
  await phonePage.goto("/app/");
  await phonePage.getByRole("link", { name: "Meer" }).click();
  await phonePage.getByRole("link", { name: "Contact" }).click();
  await expect(phonePage.getByRole("heading", { name: `Werkgroep ${group.name}` })).toBeVisible();
  const open = phonePage.getByRole("link", { name: "Open de WhatsApp-groep" });
  await expect(open).toHaveAttribute("href", link);
  await expect(open).toHaveAttribute("target", "_blank");

  const otherPhone = await browser.newContext({
    ...devices["Pixel 7"],
    baseURL: `http://localhost:${process.env.MOBILE_PORT}`,
  });
  const otherPage = await otherPhone.newPage();
  await createSession(otherPhone, otherVolunteer);
  await otherPage.goto("/app/");
  const contactAnswer = otherPage.waitForResponse((r) => r.url().includes("/api/contact"));
  await otherPage.getByRole("link", { name: "Meer" }).click();
  await contactAnswer;
  await expect(otherPage.getByRole("button", { name: "Log uit" })).toBeVisible();
  await expect(otherPage.getByRole("link", { name: "Contact" })).toHaveCount(0);
  await otherPage.goto("/app/more/contact");
  await expect(otherPage.getByText("Er zijn nog geen links ingesteld.")).toBeVisible();

  await otherPhone.close();
  await phone.close();
  await portal.close();
});
