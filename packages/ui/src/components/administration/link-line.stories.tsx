import type { Meta, StoryObj } from "@storybook/react-vite";
import { LinkLine } from "./link-line";

const meta = {
  title: "LinkLine",
  component: LinkLine,
  args: { label: "WhatsApp-community", url: "https://chat.whatsapp.com/VoorbeeldCommunity" },
  parameters: { visualViewport: { width: 1280, height: 800 } },
} satisfies Meta<typeof LinkLine>;
export default meta;

type Story = StoryObj<typeof meta>;

export const WithLink: Story = {};
export const WithoutLink: Story = { args: { label: "Website", url: null } };
