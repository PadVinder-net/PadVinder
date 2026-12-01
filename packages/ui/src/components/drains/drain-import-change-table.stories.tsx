import type { Meta, StoryObj } from "@storybook/react-vite";
import { DrainImportChangeTable } from "./drain-import-change-table";
import { drainImportRowsFixture } from "./fixtures";

const meta = {
  title: "DrainImportChangeTable",
  component: DrainImportChangeTable,
  args: { rows: drainImportRowsFixture, hoveredId: null, onHover: () => {} },
  parameters: { visualViewport: { width: 1024, height: 768 } },
} satisfies Meta<typeof DrainImportChangeTable>;
export default meta;

type Story = StoryObj<typeof meta>;

export const EveryChange: Story = {};
