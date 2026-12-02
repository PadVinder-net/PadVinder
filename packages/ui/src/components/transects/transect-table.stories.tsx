import type { Meta, StoryObj } from "@storybook/react-vite";
import { transectSummariesFixture } from "./fixtures";
import { TransectTable } from "./transect-table";

const meta = {
  title: "TransectTable",
  component: TransectTable,
  args: {
    transects: transectSummariesFixture,
    hoveredId: null,
    onHover: () => {},
    onOpen: () => {},
  },
  // The portal is a desktop layout.
  parameters: { visualViewport: { width: 1024, height: 768 } },
} satisfies Meta<typeof TransectTable>;
export default meta;

type Story = StoryObj<typeof meta>;

export const List: Story = {};
