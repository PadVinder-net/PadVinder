import type { Meta, StoryObj } from "@storybook/react-vite";
import { FilterBadges } from "./filter-badges";

const meta = {
  title: "FilterBadges",
  component: FilterBadges,
  parameters: { visualViewport: { width: 1024, height: 200 } },
} satisfies Meta<typeof FilterBadges>;
export default meta;

type Story = StoryObj<typeof meta>;

export const Drains: Story = {
  args: {
    label: "Filter",
    value: "all",
    items: [
      { value: "all", label: "Alles" },
      { value: "farFromStreet", label: "Ver van een straat" },
    ],
    onChange: () => {},
  },
};
