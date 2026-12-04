import type { Meta, StoryObj } from "@storybook/react-vite";
import { ConnectionBar } from "./connection-bar";

const meta = {
  title: "ConnectionBar",
  component: ConnectionBar,
  args: {
    online: true,
    waitingCount: 0,
    waitingCheckCount: 0,
    refusedCheckCount: 0,
    refusedRoundCount: 0,
    onOpenRefused: () => {},
  },
  parameters: { layout: "fullscreen" },
} satisfies Meta<typeof ConnectionBar>;
export default meta;

type Story = StoryObj<typeof meta>;

export const Offline: Story = {
  args: { online: false, waitingCount: 3, waitingCheckCount: 3 },
};
export const Sending: Story = { args: { waitingCount: 1, waitingCheckCount: 1 } };
export const Refused: Story = { args: { refusedCheckCount: 2 } };
