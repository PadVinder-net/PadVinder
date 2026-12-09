import type { Meta, StoryObj } from "@storybook/react-vite";
import { userEvent, within } from "storybook/test";
import { OtherAnimalSheet } from "./other-animal-sheet";

const meta = {
  title: "OtherAnimalSheet",
  component: OtherAnimalSheet,
  args: {
    entries: [
      { kind: "unknown", label: "Onbekend" },
      // An official species without a default tile, as the app lists it.
      {
        kind: "species",
        speciesId: "01a204b4-08c8-7753-aab2-dc5ce3aaa0bf",
        label: "kamsalamander",
      },
      { kind: "other", otherName: "muis", label: "muis" },
      { kind: "other", otherName: "egel", label: "egel" },
    ],
    speciesNames: ["gewone pad", "bruine kikker"],
    onPick: () => {},
    onClose: () => {},
  },
  parameters: { layout: "fullscreen" },
  decorators: [
    (Story) => (
      // The sheet covers the lower part of a phone screen.
      <div className="h-[844px] max-w-[390px]">
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof OtherAnimalSheet>;
export default meta;

type Story = StoryObj<typeof meta>;

export const Empty: Story = {};
export const WithTypedText: Story = {
  play: async ({ canvasElement }) => {
    const body = within(canvasElement.ownerDocument.body);
    await userEvent.type(await body.findByPlaceholderText("Zoek een dier"), "Grote muis");
  },
};

/** Many other animals: the list scrolls under the field, and the sheet keeps its height. */
export const ManyEntries: Story = {
  args: {
    entries: [
      { kind: "unknown", label: "Onbekend" },
      ...[
        "muis",
        "egel",
        "spitsmuis",
        "woelmuis",
        "rat",
        "mol",
        "slak",
        "worm",
        "kever",
        "spin",
      ].map((name) => ({ kind: "other" as const, otherName: name, label: name })),
    ],
  },
};

export const ManyEntriesFiltered: Story = {
  args: ManyEntries.args,
  play: async ({ canvasElement }) => {
    const body = within(canvasElement.ownerDocument.body);
    await userEvent.type(await body.findByPlaceholderText("Zoek een dier"), "mui");
  },
};
