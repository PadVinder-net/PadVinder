import type { Meta, StoryObj } from "@storybook/react-vite";
import { DrainChecksTable } from "./drain-checks-table";
import { drainChecksFixture } from "./fixtures";

const meta = {
  title: "DrainChecksTable",
  component: DrainChecksTable,
  args: { checks: drainChecksFixture, season: 2027 },
  // The portal is a desktop layout; the table spans the drain's page under its details and map.
  parameters: { visualViewport: { width: 1280, height: 800 } },
  decorators: [
    (Story) => (
      <div className="max-w-7xl p-4">
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof DrainChecksTable>;
export default meta;

type Story = StoryObj<typeof meta>;

export const FourChecks: Story = {};
export const Empty: Story = { args: { checks: [] } };
