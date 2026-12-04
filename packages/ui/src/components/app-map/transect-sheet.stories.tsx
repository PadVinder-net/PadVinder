import type { Meta, StoryObj } from "@storybook/react-vite";
import { appMapRunningRound, appMapTransectsFixture } from "@padvinder/contracts/fixtures";
import { roundNow } from "../drain-check/round-fixtures";
import { TransectSheet } from "./transect-sheet";

const meta = {
  title: "AppMap/TransectSheet",
  component: TransectSheet,
  args: {
    transect: appMapTransectsFixture[0]!,
    now: roundNow,
    onStartRound: () => {},
    onClose: () => {},
  },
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
export const CanRecheck: Story = {
  args: {
    transect: {
      ...appMapTransectsFixture[0]!,
      checkStatus: { status: "canRecheck", decidingAttemptAt: "2027-03-10T19:00:00+01:00" },
    },
  },
};
export const BeingWalked: Story = {
  args: {
    transect: {
      ...appMapTransectsFixture[0]!,
      checkStatus: { status: "beingWalked", decidingAttemptAt: null },
      runningRounds: [appMapRunningRound],
    },
  },
};
export const RegularRoute: Story = {
  args: { transect: { ...appMapTransectsFixture[0]!, kind: "regular" } },
};
