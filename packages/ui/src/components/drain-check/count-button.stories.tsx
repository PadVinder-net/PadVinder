import type { Meta, StoryObj } from "@storybook/react-vite";
import { CountButton } from "./count-button";

const meta = {
  title: "CountButton",
  component: CountButton,
  args: { tone: "alive", count: 0, onChange: () => {} },
  decorators: [
    (Story) => (
      <div className="w-44 p-4 [--tile-inset:0.5rem] [--tile-radius:1rem]">
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof CountButton>;
export default meta;

type Story = StoryObj<typeof meta>;

export const AliveZero: Story = {};
export const DeadCounting: Story = { args: { tone: "dead", count: 4 } };
