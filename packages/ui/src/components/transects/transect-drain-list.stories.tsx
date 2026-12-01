import type { Meta, StoryObj } from "@storybook/react-vite";
import { lineDrainsFixture } from "./fixtures";
import { TransectDrainList } from "./transect-drain-list";

const meta = {
  title: "TransectDrainList",
  component: TransectDrainList,
  args: { heading: "", drains: [], mode: "view", onRemove: () => {}, onAdd: () => {} },
  parameters: { visualViewport: { width: 640, height: 480 } },
} satisfies Meta<typeof TransectDrainList>;
export default meta;

type Story = StoryObj<typeof meta>;

export const View: Story = {
  args: {
    heading: "Putten op dit traject (4), in loopvolgorde",
    drains: lineDrainsFixture.slice(0, 4),
    mode: "view",
  },
};

export const OnTransectWithMark: Story = {
  args: {
    heading: "Putten op dit traject (4), in loopvolgorde",
    drains: lineDrainsFixture.slice(0, 4).map((drain, i) => ({ ...drain, alongLine: i !== 2 })),
    mode: "onTransect",
  },
};

export const Along: Story = {
  args: {
    heading: "Langs dit traject, niet erop (2)",
    drains: lineDrainsFixture.slice(4, 6),
    mode: "along",
  },
};
