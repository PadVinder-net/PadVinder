import type { Meta, StoryObj } from "@storybook/react-vite";
import { TransectFields } from "./transect-fields";

const meta = {
  title: "TransectFields",
  component: TransectFields,
  args: {
    name: "",
    onNameChange: () => {},
    workingGroups: [
      { id: "wg-noord", name: "Noord" },
      { id: "wg-zuid", name: "Zuid" },
    ],
    workingGroupId: "wg-noord",
    onWorkingGroupChange: () => {},
  },
  parameters: { visualViewport: { width: 640, height: 480 } },
} satisfies Meta<typeof TransectFields>;
export default meta;

type Story = StoryObj<typeof meta>;

export const New: Story = {};

export const InfoOpen: Story = { args: { name: "Rondje Noord", initialInfoOpen: true } };
