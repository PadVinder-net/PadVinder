import type { ContactResponse } from "@padvinder/contracts";
import { contactFixture } from "@padvinder/contracts/fixtures";
import { render, screen } from "@testing-library/react";
import { expect, test } from "vitest";
import { ContactLinks } from "./contact-links";

const groupText = /^Een vraag of een probleem\?/;
const privacyText = /^Meedoen in WhatsApp is vrijwillig\./;
const organization = contactFixture.organizations[0]!;
const withOrganization = (changes: Partial<ContactResponse["organizations"][number]>) => ({
  organizations: [{ ...organization, ...changes }],
});
const withoutGroupLinks = withOrganization({
  workingGroups: organization.workingGroups.map((group) => ({ ...group, whatsappGroupUrl: null })),
});

function texts() {
  return screen.getAllByRole("heading").map((heading) => heading.textContent);
}

test("both paragraphs, groups first, then the organization with its two buttons", () => {
  render(<ContactLinks contact={contactFixture} />);
  expect(screen.getByText(groupText)).toHaveTextContent(
    "Een vraag of een probleem? Stel je vraag in de WhatsApp-groep van je werkgroep.",
  );
  expect(screen.getByText(privacyText)).toHaveTextContent(
    "Meedoen in WhatsApp is vrijwillig. In een groep zien de andere leden je telefoonnummer.",
  );
  expect(texts()).toEqual(["Werkgroep Noord", "Paddentrek Voorbeeldstad"]);
  expect(screen.getAllByRole("link").map((link) => link.textContent)).toEqual([
    "Open de WhatsApp-groep",
    "Open de WhatsApp-community",
    "Naar de website",
  ]);
});

test("without a group link: no first paragraph, the second stays for the community", () => {
  render(<ContactLinks contact={withoutGroupLinks} />);
  expect(screen.queryByText(groupText)).toBeNull();
  expect(screen.getByText(privacyText)).toBeVisible();
  expect(texts()).toEqual(["Paddentrek Voorbeeldstad"]);
});

test("only a website: no paragraphs", () => {
  render(
    <ContactLinks
      contact={{
        organizations: [{ ...withoutGroupLinks.organizations[0]!, whatsappCommunityUrl: null }],
      }}
    />,
  );
  expect(screen.queryByText(groupText)).toBeNull();
  expect(screen.queryByText(privacyText)).toBeNull();
  expect(screen.getAllByRole("link").map((link) => link.textContent)).toEqual(["Naar de website"]);
});

test("every button opens in a new tab with noopener noreferrer", () => {
  render(<ContactLinks contact={contactFixture} />);
  const links = screen.getAllByRole("link");
  expect(links.map((link) => link.getAttribute("href"))).toEqual([
    "https://chat.whatsapp.com/VoorbeeldNoord",
    "https://chat.whatsapp.com/VoorbeeldCommunity",
    "https://paddentrek-voorbeeldstad.example",
  ]);
  for (const link of links) {
    expect(link).toHaveAttribute("target", "_blank");
    expect(link).toHaveAttribute("rel", "noopener noreferrer");
  }
});

test("nothing set: the empty text", () => {
  render(
    <ContactLinks
      contact={withOrganization({
        websiteUrl: null,
        whatsappCommunityUrl: null,
        workingGroups: [],
      })}
    />,
  );
  expect(screen.getByText("Er zijn nog geen links ingesteld.")).toBeVisible();
  expect(screen.queryAllByRole("link")).toEqual([]);
  expect(screen.queryByText(privacyText)).toBeNull();
});
