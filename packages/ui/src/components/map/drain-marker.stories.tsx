import type { Meta, StoryObj } from "@storybook/react-vite";
import { DrainMarker } from "./drain-marker";

const meta = { title: "DrainMarker", component: DrainMarker } satisfies Meta<typeof DrainMarker>;
export default meta;

type Story = StoryObj<typeof meta>;

export const Numbered: Story = {
  args: { drain: { variant: "numbered", color: "#2563eb", number: 3 } },
};
export const Next: Story = {
  args: { drain: { variant: "numbered", color: "#2563eb", number: 12, next: true } },
};
export const NoTransectColor: Story = {
  args: { drain: { variant: "numbered", color: null, number: 4 } },
};
