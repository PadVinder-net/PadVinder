import type { Meta, StoryObj } from "@storybook/react-vite";
import { StatusChip } from "./status-chip";

const meta = { title: "StatusChip", component: StatusChip } satisfies Meta<typeof StatusChip>;
export default meta;

type Story = StoryObj<typeof meta>;

export const AllStatuses: Story = {
  args: { status: "due" },
  render: () => (
    <div className="flex flex-col items-start gap-2 p-4">
      <StatusChip status="due" />
      <StatusChip status="beingWalked" />
      <StatusChip status="canRecheck" />
      <StatusChip status="recentlyChecked" />
    </div>
  ),
};
