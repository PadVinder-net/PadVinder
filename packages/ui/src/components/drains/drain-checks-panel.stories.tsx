import type { Meta, StoryObj } from "@storybook/react-vite";
import { DrainChecksPanel } from "./drain-checks-panel";
import { drainChecksFixture } from "./fixtures";

const meta = {
  title: "DrainChecksPanel",
  component: DrainChecksPanel,
  args: {
    municipalId: "VBS-001",
    checks: drainChecksFixture,
    error: null,
    onRetry: () => {},
    onClose: () => {},
  },
  // The portal is a desktop layout; the panel sits in the table column beside the map.
  parameters: { visualViewport: { width: 1280, height: 800 } },
  decorators: [
    (Story) => (
      <div className="max-w-2xl p-4">
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof DrainChecksPanel>;
export default meta;

type Story = StoryObj<typeof meta>;

export const FourChecks: Story = {};
export const Empty: Story = { args: { checks: [] } };
