import { SAFETY_TEST, seasonOf, type MeResponse } from "@padvinder/contracts";
import { meFixture, workingGroupsFixture } from "@padvinder/contracts/fixtures";
import { mockFetch } from "@padvinder/api-client/testing";
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, test, vi } from "vitest";
import { renderApp } from "../../testing/render-app";

vi.mock("../../hooks/use-service-worker", () => ({
  useServiceWorker: () => ({ needRefresh: false, checking: false, applyUpdate: vi.fn() }),
}));

const directory = { workingGroups: workingGroupsFixture };
const noContact = { organizations: [] };

test("Meer opens the screen of the safety test", async () => {
  mockFetch({ "/api/me": meFixture, "/api/working-groups": directory, "/api/contact": noContact });
  renderApp("/app/more");
  const link = await screen.findByRole("link", { name: "Veiligheidstoets" });
  expect(link).toHaveAttribute("href", "/app/more/safety-test");
});

test("without a clearance, Start de toets opens the test", async () => {
  mockFetch({ "/api/me": meFixture });
  renderApp("/app/more/safety-test");
  expect(await screen.findByRole("heading", { name: "Veiligheidstoets" })).toBeVisible();
  expect(screen.queryByText(/Gedaan op/)).toBeNull();
  expect(
    screen.getByText(
      `Voordat je putten controleert, doe je de veiligheidstoets. Je leest hoe je veilig een put controleert, beantwoordt zes vragen en gaat akkoord met de afspraken. De toets geldt voor dit seizoen, tot en met 31 oktober ${seasonOf(new Date())}.`,
    ),
  ).toBeVisible();
  await userEvent.click(screen.getByRole("button", { name: "Start de toets" }));
  expect(await screen.findByRole("dialog", { name: SAFETY_TEST.explanation.title })).toBeVisible();
  await userEvent.click(screen.getByRole("button", { name: "Verder" }));
  expect(await screen.findByText(SAFETY_TEST.questions[0]!.text)).toBeVisible();
});

test("with a clearance, it says when it was done and opens the explanation to read again", async () => {
  const cleared: MeResponse = {
    ...meFixture,
    safetyClearance: { season: seasonOf(new Date()), passedAt: new Date().toISOString() },
  };
  mockFetch({ "/api/me": cleared });
  renderApp("/app/more/safety-test");
  expect(await screen.findByText(/^Gedaan op /)).toBeVisible();
  expect(screen.getByText(`Geldig tot en met 31 oktober ${seasonOf(new Date())}.`)).toBeVisible();
  expect(screen.queryByRole("button", { name: "Start de toets" })).toBeNull();
  await userEvent.click(screen.getByRole("button", { name: "Lees de uitleg opnieuw" }));
  expect(await screen.findByRole("dialog", { name: SAFETY_TEST.explanation.title })).toBeVisible();
  // Reading again is not the test: Verder closes the explanation.
  await userEvent.click(screen.getByRole("button", { name: "Verder" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(screen.queryByText(SAFETY_TEST.questions[0]!.text)).toBeNull();
});

test("a clearance of last season counts as none", async () => {
  const old: MeResponse = {
    ...meFixture,
    safetyClearance: { season: seasonOf(new Date()) - 1, passedAt: "2025-12-01T10:00:00+01:00" },
  };
  mockFetch({ "/api/me": old });
  renderApp("/app/more/safety-test");
  expect(await screen.findByRole("button", { name: "Start de toets" })).toBeVisible();
  expect(screen.queryByText(/Gedaan op/)).toBeNull();
});
