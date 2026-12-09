import { contactFixture, meFixture } from "@padvinder/contracts/fixtures";
import { mockFetch } from "@padvinder/api-client/testing";
import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, test, vi } from "vitest";
import { renderApp } from "../../testing/render-app";

vi.mock("../../hooks/use-service-worker", () => ({
  useServiceWorker: () => ({ needRefresh: false, checking: false, applyUpdate: vi.fn() }),
}));

test("shows the links from /api/contact", async () => {
  mockFetch({ "/api/me": meFixture, "/api/contact": contactFixture });
  renderApp("/app/more/contact");
  expect(await screen.findByRole("heading", { name: "Contact" })).toBeVisible();
  expect(screen.getByRole("link", { name: "Terug" })).toHaveAttribute("href", "/app/more");
  expect(await screen.findByRole("link", { name: "Open de WhatsApp-groep" })).toHaveAttribute(
    "href",
    "https://chat.whatsapp.com/VoorbeeldNoord",
  );
  expect(screen.getByRole("heading", { name: "Werkgroep Noord" })).toBeVisible();
});

test("a failed load offers Probeer opnieuw", async () => {
  let fail = true;
  mockFetch({
    "/api/me": meFixture,
    "/api/contact": () => {
      if (fail) throw new TypeError("Failed to fetch");
      return contactFixture;
    },
  });
  renderApp("/app/more/contact");
  const retry = await screen.findByRole("button", { name: "Probeer opnieuw" });
  expect(screen.getByRole("alert")).toBeVisible();
  fail = false;
  await userEvent.click(retry);
  expect(await screen.findByRole("link", { name: "Naar de website" })).toBeVisible();
});
