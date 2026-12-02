import type { Meta, StoryObj } from "@storybook/react-vite";
import { LocationButton } from "./location-button";

const meta = {
  title: "AppMap/LocationButton",
  component: LocationButton,
  args: { state: "off", onClick: () => {} },
  decorators: [
    (Story) => (
      <div className="flex h-24 items-end justify-end bg-gray-200 p-3">
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof LocationButton>;
export default meta;

type Story = StoryObj<typeof meta>;

export const Off: Story = {};
export const Waiting: Story = { args: { state: "waiting" } };
export const Showing: Story = { args: { state: "showing" } };
