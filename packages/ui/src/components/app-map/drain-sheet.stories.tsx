import type { Meta, StoryObj } from "@storybook/react-vite";
import { appMapDrainsFixture, appMapOwnCheck } from "@padvinder/contracts/fixtures";
import { roundNow } from "../drain-check/round-fixtures";
import { DrainSheet } from "./drain-sheet";

const meta = {
  title: "AppMap/DrainSheet",
  component: DrainSheet,
  args: {
    drain: appMapDrainsFixture[1]!,
    now: roundNow,
    onOpenTransect: () => {},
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
} satisfies Meta<typeof DrainSheet>;
export default meta;

type Story = StoryObj<typeof meta>;

export const OnTwoRoutes: Story = {};
export const OnNoRoute: Story = { args: { drain: appMapDrainsFixture[4]! } };
export const WithoutStreetOrType: Story = { args: { drain: appMapDrainsFixture[5]! } };
export const TwoOrganizations: Story = { args: { organizationName: "Paddentrek Voorbeeldstad" } };

const withStatus = (checkStatus: (typeof appMapDrainsFixture)[number]["checkStatus"]) => ({
  ...appMapDrainsFixture[0]!,
  checkStatus,
});
export const CheckedWithOwnCheck: Story = {
  args: {
    drain: withStatus({
      status: "recentlyChecked",
      lastCheckedAt: "2027-03-12T20:05:00+01:00",
      lastAttempt: null,
      failedThreeTimes: false,
    }),
    ownChecks: [{ ...appMapOwnCheck, pending: false }],
    onCheck: () => {},
    onEditCheck: () => {},
  },
};
export const FailedAttemptAfterCheck: Story = {
  args: {
    drain: withStatus({
      status: "canRecheck",
      lastCheckedAt: "2027-03-08T19:00:00+01:00",
      lastAttempt: {
        outcome: "failed",
        failureReason: "car_on_drain",
        observedAt: "2027-03-12T19:00:00+01:00",
      },
      failedThreeTimes: false,
    }),
    onCheck: () => {},
  },
};
/** On the round screen: no tab bar under it, and the routes are not links. */
export const OnTheRoundScreen: Story = {
  args: { placement: "bottom", onOpenTransect: undefined, onCheck: () => {} },
};
