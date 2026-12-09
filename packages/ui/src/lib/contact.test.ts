import type { ContactResponse } from "@padvinder/contracts";
import { contactFixture } from "@padvinder/contracts/fixtures";
import { expect, test } from "vitest";
import { contactSections } from "./contact";

test("a group without a link and an organization without links are left out", () => {
  const contact: ContactResponse = {
    organizations: [
      ...contactFixture.organizations,
      {
        id: "01a3f1c0-5a10-7c04-8c04-0a1b2c3d4e04",
        name: "Paddentrek Zonderlink",
        websiteUrl: null,
        whatsappCommunityUrl: null,
        workingGroups: [
          { id: "01a3f1c0-5a10-7c05-8c05-0a1b2c3d4e05", name: "Dorp", whatsappGroupUrl: null },
        ],
      },
    ],
  };
  expect(contactSections(contact)).toEqual({
    workingGroups: [
      {
        id: "01a3f1c0-5a10-7c02-8c02-0a1b2c3d4e02",
        name: "Noord",
        whatsappGroupUrl: "https://chat.whatsapp.com/VoorbeeldNoord",
      },
    ],
    organizations: [
      {
        id: "01a3f1c0-5a10-7c01-8c01-0a1b2c3d4e01",
        name: "Paddentrek Voorbeeldstad",
        websiteUrl: "https://paddentrek-voorbeeldstad.example",
        whatsappCommunityUrl: "https://chat.whatsapp.com/VoorbeeldCommunity",
      },
    ],
  });
});

test("groups keep the answer's order across organizations", () => {
  const [org] = contactFixture.organizations;
  const contact: ContactResponse = {
    organizations: [
      { ...org!, websiteUrl: null, whatsappCommunityUrl: null },
      {
        id: "01a3f1c0-5a10-7c04-8c04-0a1b2c3d4e04",
        name: "Paddentrek Anders",
        websiteUrl: null,
        whatsappCommunityUrl: null,
        workingGroups: [
          {
            id: "01a3f1c0-5a10-7c05-8c05-0a1b2c3d4e05",
            name: "Dorp",
            whatsappGroupUrl: "https://chat.whatsapp.com/VoorbeeldDorp",
          },
        ],
      },
    ],
  };
  const sections = contactSections(contact);
  expect(sections.workingGroups.map((group) => group.name)).toEqual(["Noord", "Dorp"]);
  expect(sections.organizations).toEqual([]);
});
