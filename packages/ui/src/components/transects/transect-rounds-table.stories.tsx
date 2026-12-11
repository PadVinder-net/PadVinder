import type { Meta, StoryObj } from "@storybook/react-vite";
import { transectRoundsFixture } from "./fixtures";
import { TransectRoundsTable } from "./transect-rounds-table";

const meta = {
  title: "TransectRoundsTable",
  component: TransectRoundsTable,
  args: { rounds: transectRoundsFixture },
  // The portal is a desktop layout; the table spans the transect's page under its details.
  parameters: { visualViewport: { width: 1280, height: 800 } },
  decorators: [
    (Story) => (
      <div className="max-w-7xl p-4">
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof TransectRoundsTable>;
export default meta;

type Story = StoryObj<typeof meta>;

export const FourRounds: Story = {};
export const Empty: Story = { args: { rounds: [] } };
