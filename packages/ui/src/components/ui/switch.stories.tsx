import type { Meta, StoryObj } from "@storybook/react-vite";
import { Switch } from "./switch";

const meta = { title: "Switch", component: Switch } satisfies Meta<typeof Switch>;
export default meta;

type Story = StoryObj<typeof meta>;

export const OnAndOff: Story = {
  render: () => (
    <div className="flex flex-col gap-4 p-4 text-lg">
      <label className="flex items-center gap-3">
        <Switch defaultChecked aria-label="Aan" /> Aan
      </label>
      <label className="flex items-center gap-3">
        <Switch aria-label="Uit" /> Uit
      </label>
    </div>
  ),
};
