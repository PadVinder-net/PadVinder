import type { Meta, StoryObj } from "@storybook/react-vite";
import { Button } from "./button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "./select";

const meta = { title: "Select", component: Select } satisfies Meta<typeof Select>;
export default meta;

type Story = StoryObj<typeof meta>;

// The open list lies over a button, so a list without its own background shows the button
// through it.
export const OpenOverButton: Story = {
  parameters: { visualScreenshot: "page" },
  render: () => (
    <div className="flex h-72 flex-col gap-2 p-4">
      <Select defaultOpen defaultValue="noord">
        <SelectTrigger aria-label="Werkgroep" className="w-48">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="noord">Noord</SelectItem>
          <SelectItem value="zuid">Zuid</SelectItem>
          <SelectItem value="dorp">Dorp</SelectItem>
        </SelectContent>
      </Select>
      <Button variant="outline" size="lg" className="w-full">
        Nieuwe werkgroep
      </Button>
    </div>
  ),
};
