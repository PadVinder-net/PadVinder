import type { Meta, StoryObj } from "@storybook/react-vite";
import { appMapDrainsFixture } from "@padvinder/contracts/fixtures";
import { DrainSheet } from "./drain-sheet";

const meta = {
  title: "AppMap/DrainSheet",
  component: DrainSheet,
  args: { drain: appMapDrainsFixture[1]!, onOpenTransect: () => {}, onClose: () => {} },
  parameters: { layout: "fullscreen" },
  decorators: [
    (Story) => (
      <div className="relative h-[844px] max-w-[390px] bg-gray-200">
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof DrainSheet>;
export default meta;

type Story = StoryObj<typeof meta>;

export const OnTwoRoutes: Story = {};
export const OnNoRoute: Story = { args: { drain: appMapDrainsFixture[4]! } };
export const WithoutStreetOrType: Story = { args: { drain: appMapDrainsFixture[5]! } };
export const TwoOrganizations: Story = { args: { organizationName: "Paddentrek Voorbeeldstad" } };
