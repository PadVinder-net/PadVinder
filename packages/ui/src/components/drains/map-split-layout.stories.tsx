import type { Meta, StoryObj } from "@storybook/react-vite";
import { MapSplitLayout } from "./map-split-layout";

const meta = {
  title: "MapSplitLayout",
  component: MapSplitLayout,
  args: {
    table: (
      <ul className="space-y-2">
        {["VBS-001", "VBS-002", "VBS-003", "VBS-004"].map((id) => (
          <li key={id} className="rounded border p-3">
            {id}
          </li>
        ))}
      </ul>
    ),
    map: <div className="flex h-full items-center justify-center bg-muted">Kaart</div>,
  },
} satisfies Meta<typeof MapSplitLayout>;
export default meta;

type Story = StoryObj<typeof meta>;

export const Wide: Story = { parameters: { visualViewport: { width: 1280, height: 800 } } };
export const Narrow: Story = {};
export const WideHalf: Story = {
  args: { mapShare: "half" },
  parameters: { visualViewport: { width: 1280, height: 800 } },
};
