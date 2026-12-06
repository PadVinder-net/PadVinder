import { officialSpeciesIds } from "@padvinder/contracts";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { speciesPicture } from "../../lib/species-pictures";
import { AnimalGrid, type AnimalTileModel } from "./animal-grid";

const names = [
  ["bruineKikker", "Bruine kikker"],
  ["gewonePad", "Gewone pad"],
  ["groeneKikker", "Groene kikker"],
  ["kamsalamander", "Kamsalamander"],
  ["kleineWatersalamander", "Kleine watersalamander"],
] as const;

const tiles: AnimalTileModel[] = [
  ...names.map(([key, name], index) => ({
    key: officialSpeciesIds[key],
    kind: "species" as const,
    speciesId: officialSpeciesIds[key],
    name,
    picture: speciesPicture(officialSpeciesIds[key]),
    alive: index === 1 ? 2 : 0,
    dead: index === 1 ? 1 : 0,
  })),
  {
    key: "other:muis",
    kind: "other",
    otherName: "muis",
    name: "muis",
    picture: speciesPicture(null),
    alive: 1,
    dead: 0,
  },
];

const meta = {
  title: "AnimalGrid",
  component: AnimalGrid,
  args: { tiles, onChange: () => {}, onOpenOther: () => {} },
  decorators: [
    (Story) => (
      <div className="max-w-sm">
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof AnimalGrid>;
export default meta;

export const Default: StoryObj<typeof meta> = {
  parameters: { visualViewport: { width: 390, height: 1300 } },
};
