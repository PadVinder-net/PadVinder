import type { Meta, StoryObj } from "@storybook/react-vite";
import { appMapTransectsFixture } from "@padvinder/contracts/fixtures";
import { TransectSheet } from "./transect-sheet";

const meta = {
  title: "AppMap/TransectSheet",
  component: TransectSheet,
  args: { transect: appMapTransectsFixture[0]!, onClose: () => {} },
  parameters: { layout: "fullscreen" },
  decorators: [
    (Story) => (
      <div className="relative h-[844px] max-w-[390px] bg-gray-200">
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof TransectSheet>;
export default meta;

type Story = StoryObj<typeof meta>;

export const Default: Story = {};
export const TwoOrganizations: Story = { args: { organizationName: "Paddentrek Voorbeeldstad" } };
