import type { Meta, StoryObj } from "@storybook/react-vite";
import { DrainImportProgress } from "./drain-import-progress";

const meta = {
  title: "DrainImportProgress",
  component: DrainImportProgress,
  args: { stage: "fetching_streets", failed: false },
} satisfies Meta<typeof DrainImportProgress>;
export default meta;

type Story = StoryObj<typeof meta>;

export const FetchingStreets: Story = {};
export const BuildingOverview: Story = { args: { stage: "building_overview" } };
export const Failed: Story = { args: { failed: true } };
