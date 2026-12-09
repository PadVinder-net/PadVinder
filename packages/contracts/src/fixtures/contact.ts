import type { ContactResponse } from "../contact";

// Made-up links, as in the seed.
export const contactFixture: ContactResponse = {
  organizations: [
    {
      id: "01a3f1c0-5a10-7c01-8c01-0a1b2c3d4e01",
      name: "Paddentrek Voorbeeldstad",
      websiteUrl: "https://paddentrek-voorbeeldstad.example",
      whatsappCommunityUrl: "https://chat.whatsapp.com/VoorbeeldCommunity",
      workingGroups: [
        {
          id: "01a3f1c0-5a10-7c02-8c02-0a1b2c3d4e02",
          name: "Noord",
          whatsappGroupUrl: "https://chat.whatsapp.com/VoorbeeldNoord",
        },
        { id: "01a3f1c0-5a10-7c03-8c03-0a1b2c3d4e03", name: "Zuid", whatsappGroupUrl: null },
      ],
    },
  ],
};
