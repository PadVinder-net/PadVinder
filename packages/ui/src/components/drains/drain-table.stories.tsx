import type { Meta, StoryObj } from "@storybook/react-vite";
import { checkFixtureNow } from "../drain-check/fixtures";
import { DrainTable } from "./drain-table";
import { drainTableFixture } from "./fixtures";

const meta = {
  title: "DrainTable",
  component: DrainTable,
  args: {
    drains: drainTableFixture,
    now: checkFixtureNow,
    hoveredId: null,
    selectedId: null,
    onHover: () => {},
    onSelect: () => {},
  },
  parameters: { visualViewport: { width: 1280, height: 800 } },
} satisfies Meta<typeof DrainTable>;
export default meta;

type Story = StoryObj<typeof meta>;

export const List: Story = {};
export const HoveredAndSelected: Story = {
  args: { hoveredId: "drain-noord-2", selectedId: "drain-noord-1" },
};
