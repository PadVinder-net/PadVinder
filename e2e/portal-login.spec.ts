import { expect, test } from "@playwright/test";

test("a mail's link fills in the address", async ({ page }) => {
  await page.goto("/#email=noor%40example.test");
  await expect(page.getByLabel("E-mailadres")).toHaveValue("noor@example.test");
});
