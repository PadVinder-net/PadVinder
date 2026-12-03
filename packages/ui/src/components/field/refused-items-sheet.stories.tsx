import type { Meta, StoryObj } from "@storybook/react-vite";
import { RefusedItemsSheet } from "./refused-items-sheet";

const meta = {
  title: "RefusedItemsSheet",
  component: RefusedItemsSheet,
  args: {
    items: [
      {
        id: "check-1",
        kind: "check",
        label: "Put 0412",
        time: "21:05",
        outcome: "Leeg",
        reason: "Je veiligheidstoets is niet meer geldig.",
      },
      {
        id: "round-1",
        kind: "round",
        label: "Ronde op Oude Postweg",
        time: "20:40",
        reason: "Deze put of ronde bestaat niet meer.",
      },
    ],
    onRemove: () => {},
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
} satisfies Meta<typeof RefusedItemsSheet>;
export default meta;

type Story = StoryObj<typeof meta>;

export const TwoItems: Story = {};
