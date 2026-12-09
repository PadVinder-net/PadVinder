import type { Meta, StoryObj } from "@storybook/react-vite";
import { Button } from "./button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "./dropdown-menu";

const meta = { title: "DropdownMenu", component: DropdownMenu } satisfies Meta<typeof DropdownMenu>;
export default meta;

type Story = StoryObj<typeof meta>;

// The open menu lies over a button, so a menu without its own background shows the button
// through it (the bug on the organization page, 9 December 2026).
export const OpenOverButton: Story = {
  parameters: { visualScreenshot: "page" },
  render: () => (
    <div className="flex h-72 flex-col items-end gap-2 p-4">
      <DropdownMenu defaultOpen>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="icon" aria-label="Meer acties">
            ⋮
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuItem variant="destructive">Verwijder als beheerder</DropdownMenuItem>
          <DropdownMenuItem>Bekijk het logboek</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <Button variant="outline" size="lg" className="mt-8 w-full">
        Nieuwe werkgroep
      </Button>
    </div>
  ),
};
