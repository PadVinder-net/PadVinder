import type { Organization, OrganizationDetail } from "../organizations";

/** The two seeded organizations, one with a contact address and links, one without. */
export const organizationsFixture: Organization[] = [
  {
    id: "0192f3c0-0000-7000-8000-0000000000a2",
    name: "Paddenwerkgroep Fictiefdorp",
    contactEmail: null,
    websiteUrl: null,
    whatsappCommunityUrl: null,
  },
  {
    id: "0192f3c0-0000-7000-8000-0000000000a1",
    name: "Paddentrek Voorbeeldstad",
    contactEmail: "contact@example.test",
    websiteUrl: "https://paddentrek-voorbeeldstad.example",
    whatsappCommunityUrl: "https://chat.whatsapp.com/VoorbeeldCommunity",
  },
];

/** An organization with two admins: one who logged in, and one who never did (no name yet). */
export const organizationDetailFixture: OrganizationDetail = {
  ...organizationsFixture[1]!,
  admins: [
    {
      userId: "0192f3c0-0000-7000-8000-0000000000c1",
      name: "Beheerder Voorbeeld",
      email: "beheerder@example.test",
      hasLoggedIn: true,
      hasPasskey: true,
      mayResetPasskeys: false,
    },
    {
      userId: "0192f3c0-0000-7000-8000-0000000000c2",
      name: "",
      email: "nieuw@example.test",
      hasLoggedIn: false,
      hasPasskey: false,
      mayResetPasskeys: false,
    },
  ],
};
