import type { ContactResponse } from "@padvinder/contracts";
import { contactFixture } from "@padvinder/contracts/fixtures";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { ContactLinks } from "./contact-links";

const organization = contactFixture.organizations[0]!;
const withoutGroupLinks: ContactResponse["organizations"][number] = {
  ...organization,
  workingGroups: organization.workingGroups.map((group) => ({ ...group, whatsappGroupUrl: null })),
};

const meta = {
  title: "ContactLinks",
  component: ContactLinks,
  args: { contact: contactFixture },
  decorators: [
    (Story) => (
      // The mobile app is phone only.
      <div className="max-w-[390px]">
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof ContactLinks>;
export default meta;

type Story = StoryObj<typeof meta>;

export const Full: Story = {};
export const TwoWorkingGroups: Story = {
  args: {
    contact: {
      organizations: [
        {
          ...organization,
          workingGroups: organization.workingGroups.map((group) => ({
            ...group,
            whatsappGroupUrl: `https://chat.whatsapp.com/Voorbeeld${group.name}`,
          })),
        },
      ],
    },
  },
};
export const NoGroupLink: Story = { args: { contact: { organizations: [withoutGroupLinks] } } };
export const WebsiteOnly: Story = {
  args: { contact: { organizations: [{ ...withoutGroupLinks, whatsappCommunityUrl: null }] } },
};
export const TwoOrganizations: Story = {
  args: {
    contact: {
      organizations: [
        organization,
        {
          id: "01a3f1c0-5a10-7c04-8c04-0a1b2c3d4e04",
          name: "Paddentrek Voorbeelddorp",
          websiteUrl: "https://paddentrek-voorbeelddorp.example",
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
    },
  },
};
export const Empty: Story = {
  args: {
    contact: {
      organizations: [{ ...withoutGroupLinks, websiteUrl: null, whatsappCommunityUrl: null }],
    },
  },
};
