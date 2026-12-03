import type { Meta, StoryObj } from "@storybook/react-vite";
import { checkFixtureNow } from "../drain-check/fixtures";
import { transectSummariesFixture } from "./fixtures";
import { TransectTable } from "./transect-table";

const meta = {
  title: "TransectTable",
  component: TransectTable,
  args: {
    transects: transectSummariesFixture,
    now: checkFixtureNow,
    hoveredId: null,
    onHover: () => {},
    onOpen: () => {},
  },
  // The portal is a desktop layout.
  parameters: { visualViewport: { width: 1280, height: 800 } },
} satisfies Meta<typeof TransectTable>;
export default meta;

type Story = StoryObj<typeof meta>;

export const List: Story = {};
