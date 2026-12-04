import type { Meta, StoryObj } from "@storybook/react-vite";
import { checkFixtureNow } from "../drain-check/fixtures";
import { transectSummariesFixture } from "./fixtures";
import { RouteStatusSummary } from "./transect-table";

const byName = (name: string) => transectSummariesFixture.find((summary) => summary.name === name)!;

const meta = {
  title: "RouteStatusSummary",
  component: RouteStatusSummary,
  args: { transect: byName("Stationsroute"), now: checkFixtureNow },
} satisfies Meta<typeof RouteStatusSummary>;
export default meta;

type Story = StoryObj<typeof meta>;

export const LastCheck: Story = {};

export const BeingWalked: Story = { args: { transect: byName("Zuidroute") } };
