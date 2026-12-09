import type { Meta, StoryObj } from "@storybook/react-vite";
import { officialSpeciesIds } from "@padvinder/contracts";
import { speciesPicture } from "../../lib/species-pictures";
import { SpeciesTile } from "./species-tile";

const meta = {
  title: "SpeciesTile",
  component: SpeciesTile,
  args: {
    name: "Gewone pad",
    picture: speciesPicture(officialSpeciesIds.gewonePad),
    alive: 0,
    dead: 0,
    onChange: () => {},
  },
  decorators: [
    (Story) => (
      <div className="w-44 p-4">
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof SpeciesTile>;
export default meta;

type Story = StoryObj<typeof meta>;

export const Zero: Story = {};
export const TwoAlive: Story = { args: { alive: 2 } };
export const ThreeAliveOneDead: Story = { args: { alive: 3, dead: 1 } };
