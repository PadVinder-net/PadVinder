import {
  meFixture,
  rejectedRequestFixture,
  waitingMeFixture,
  workingGroupsFixture,
} from "@padvinder/contracts/fixtures";
import { connectionMessage } from "@padvinder/ui";
import { mockFetch } from "@padvinder/api-client/testing";
import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, test, vi } from "vitest";
import { errorResponse, notLoggedIn, renderApp } from "../../testing/render-app";

vi.mock("../../hooks/use-service-worker", () => ({
  useServiceWorker: () => ({ needRefresh: false, checking: false, applyUpdate: vi.fn() }),
}));

const directory = { workingGroups: workingGroupsFixture };

test("saving the profile shows the saved text", async () => {
  mockFetch({
    "/api/me": meFixture,
    "PATCH /api/me": { ...meFixture, user: { ...meFixture.user, phone: "06 11112222" } },
  });
  renderApp("/app/more/profile");
  expect(await screen.findByRole("heading", { name: "Profiel" })).toBeVisible();
  expect(screen.getByText("noor@example.test")).toBeVisible();
  expect(screen.getByRole("link", { name: "Terug" })).toHaveAttribute("href", "/app/more");
  await userEvent.type(screen.getByLabelText("Telefoonnummer (optioneel)"), "06 11112222");
  await userEvent.click(screen.getByRole("button", { name: "Bewaar" }));
  expect(await screen.findByText("Je gegevens zijn bewaard.")).toBeVisible();
});

test("deleting the account ends at the login screen with the notice", async () => {
  const routes: Record<string, unknown> = {
    "/api/me": meFixture,
    "/api/working-groups": directory,
    "DELETE /api/me": new Response(null, { status: 204 }),
  };
  mockFetch(routes);
  renderApp("/app/more/profile");
  await userEvent.click(await screen.findByRole("button", { name: "Verwijder account" }));
  const dialog = await screen.findByRole("alertdialog", { name: "Account verwijderen?" });
  routes["/api/me"] = notLoggedIn();
  await userEvent.click(within(dialog).getByRole("button", { name: "Verwijder account" }));
  expect(await screen.findByRole("heading", { name: "Log in bij PadVinder" })).toBeVisible();
  expect(screen.getByRole("status")).toHaveTextContent("Je account is verwijderd.");
});

test("the last platform admin keeps the account and reads why", async () => {
  mockFetch({
    "/api/me": { ...meFixture, user: { ...meFixture.user, isPlatformAdmin: true } },
    "DELETE /api/me": errorResponse(409, "last_platform_admin"),
  });
  renderApp("/app/more/profile");
  await userEvent.click(await screen.findByRole("button", { name: "Verwijder account" }));
  const dialog = await screen.findByRole("alertdialog");
  await userEvent.click(within(dialog).getByRole("button", { name: "Verwijder account" }));
  expect(
    await within(dialog).findByText(
      "Je bent de enige hoofdbeheerder. Maak eerst iemand anders hoofdbeheerder.",
    ),
  ).toBeVisible();
});

test("a blocked deletion shows who to ask, in the dialog", async () => {
  mockFetch({
    "/api/me": meFixture,
    "DELETE /api/me": errorResponse(409, "last_coordinator", {
      blockers: [
        {
          role: "coordinator",
          workingGroupName: "Noord",
          organizationName: "Paddentrek Voorbeeldstad",
          contactEmail: "contact-voorbeeldstad@example.test",
        },
        {
          role: "organizationAdmin",
          workingGroupName: null,
          organizationName: "Paddentrek Voorbeeldstad",
          contactEmail: null,
        },
      ],
    }),
  });
  renderApp("/app/more/profile");
  await userEvent.click(await screen.findByRole("button", { name: "Verwijder account" }));
  const dialog = await screen.findByRole("alertdialog");
  await userEvent.click(within(dialog).getByRole("button", { name: "Verwijder account" }));
  const alert = await within(dialog).findByRole("alert");
  expect(alert).toHaveTextContent(
    "Je bent de enige coördinator van Noord. Vraag contact-voorbeeldstad@example.test om eerst iemand anders coördinator te maken.",
  );
  expect(alert).toHaveTextContent(
    "Je bent de enige beheerder van Paddentrek Voorbeeldstad. Vraag een hoofdbeheerder om eerst iemand anders beheerder te maken.",
  );
  // In place of the text for the code.
  expect(alert).not.toHaveTextContent("Een werkgroep heeft altijd een coördinator.");
  // The profile stays behind the dialog; no login screen.
  expect(screen.getByRole("heading", { name: "Profiel", hidden: true })).toBeInTheDocument();
  expect(screen.getByText("noor@example.test")).toBeInTheDocument();
  expect(screen.queryByRole("heading", { name: "Log in bij PadVinder", hidden: true })).toBeNull();
});

test("the deletion notice is gone after logging in again and out", async () => {
  const routes: Record<string, unknown> = {
    "/api/me": meFixture,
    "/api/working-groups": directory,
    "DELETE /api/me": new Response(null, { status: 204 }),
    "/api/auth/email-otp/send-verification-otp": { success: true },
    "/api/auth/sign-in/email-otp": { token: "x", user: {} },
    "/api/contact": { organizations: [] },
    "/api/auth/sign-out": { success: true },
  };
  mockFetch(routes);
  const { router } = renderApp("/app/more/profile");
  await userEvent.click(await screen.findByRole("button", { name: "Verwijder account" }));
  const dialog = await screen.findByRole("alertdialog");
  routes["/api/me"] = notLoggedIn();
  await userEvent.click(within(dialog).getByRole("button", { name: "Verwijder account" }));
  expect(await screen.findByText("Je account is verwijderd.")).toBeVisible();

  await userEvent.type(screen.getByLabelText("E-mailadres"), "noor@example.test");
  await userEvent.click(screen.getByRole("button", { name: "Stuur code" }));
  routes["/api/me"] = meFixture;
  await userEvent.type(await screen.findByLabelText("Code"), "123456");
  await screen.findByRole("heading", { name: "Profiel" });
  await router.navigate("/more");
  routes["/api/me"] = notLoggedIn();
  await userEvent.click(await screen.findByRole("button", { name: "Log uit" }));
  expect(await screen.findByRole("heading", { name: "Log in bij PadVinder" })).toBeVisible();
  expect(screen.queryByText("Je account is verwijderd.")).toBeNull();
});

test("a member with a pending request reads the waiting text and can withdraw it", async () => {
  const pending = { ...meFixture, membershipRequest: waitingMeFixture.membershipRequest };
  const routes: Record<string, unknown> = {
    "/api/me": pending,
    [`POST /api/membership-requests/${pending.membershipRequest!.id}/withdraw`]: new Response(
      null,
      { status: 204 },
    ),
  };
  mockFetch(routes);
  renderApp("/app/more/profile");
  const name = pending.membershipRequest!.workingGroup.name;
  expect(await screen.findByText(`Je aanmelding bij ${name} wacht op goedkeuring.`)).toBeVisible();
  expect(screen.queryByRole("button", { name: "Meld je aan bij nog een werkgroep" })).toBeNull();
  routes["/api/me"] = meFixture;
  await userEvent.click(screen.getByRole("button", { name: "Trek aanmelding in" }));
  expect(
    await screen.findByRole("button", { name: "Meld je aan bij nog een werkgroep" }),
  ).toBeVisible();
  expect(screen.queryByRole("button", { name: "Trek aanmelding in" })).toBeNull();
});

test("a rejected request shows nothing on Profiel of a member", async () => {
  mockFetch({ "/api/me": { ...meFixture, membershipRequest: rejectedRequestFixture } });
  renderApp("/app/more/profile");
  expect(
    await screen.findByRole("button", { name: "Meld je aan bij nog een werkgroep" }),
  ).toBeVisible();
  expect(screen.queryByText(/wacht op goedkeuring|niet goedgekeurd/)).toBeNull();
});

test("a failed withdraw shows the connection text and the request stays", async () => {
  const pending = { ...meFixture, membershipRequest: waitingMeFixture.membershipRequest };
  mockFetch({
    "/api/me": pending,
    [`POST /api/membership-requests/${pending.membershipRequest!.id}/withdraw`]: new Response(
      "oops",
      { status: 502 },
    ),
  });
  renderApp("/app/more/profile");
  await userEvent.click(await screen.findByRole("button", { name: "Trek aanmelding in" }));
  expect(await screen.findByRole("alert")).toHaveTextContent(connectionMessage);
  expect(screen.getByRole("button", { name: "Trek aanmelding in" })).toBeVisible();
});
