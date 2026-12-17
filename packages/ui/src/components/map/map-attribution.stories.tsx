import type { Meta, StoryObj } from "@storybook/react-vite";
import { MapAttribution } from "./map-attribution";

const OPENFREEMAP =
  '<a href="https://openfreemap.org" target="_blank">OpenFreeMap</a> <a href="https://www.openmaptiles.org/" target="_blank">&copy; OpenMapTiles</a> Data from <a href="https://www.openstreetmap.org/copyright" target="_blank">OpenStreetMap</a>';

const meta = {
  title: "MapAttribution",
  component: MapAttribution,
  args: { attributions: [OPENFREEMAP] },
  decorators: [
    (Story) => (
      <div className="inline-block bg-white/50 px-[5px] text-xs leading-5">
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof MapAttribution>;
export default meta;

type Story = StoryObj<typeof meta>;

export const Credit: Story = {};

/** The dialog is portalled to the body, so the screenshot takes the whole page. */
export const Sources: Story = {
  args: { defaultOpen: true },
  parameters: { visualScreenshot: "page" },
};
