import { SAFETY_TEST } from "@padvinder/contracts";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { userEvent, within } from "storybook/test";
import { SafetyTestDeclaration } from "./safety-test-declaration";

const meta = {
  title: "SafetyTest/Declaration",
  component: SafetyTestDeclaration,
  args: {
    declaration: SAFETY_TEST.declaration,
    sending: false,
    error: null,
    onAccept: () => {},
    onClose: () => {},
  },
  parameters: { layout: "fullscreen" },
  decorators: [
    (Story) => (
      // The transform makes the screen's fixed position relative to this phone-sized box.
      <div className="h-[844px] w-[390px] [transform:translateZ(0)]">
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof SafetyTestDeclaration>;
export default meta;

type Story = StoryObj<typeof meta>;

async function tick(canvasElement: HTMLElement, count: number) {
  const boxes = within(canvasElement).getAllByRole("checkbox");
  for (const box of boxes.slice(0, count)) await userEvent.click(box);
}

export const TwoTicked: Story = {
  play: ({ canvasElement }) => tick(canvasElement, 2),
};

export const Offline: Story = {
  args: { error: "Je bent offline. Probeer het opnieuw als je weer verbinding hebt." },
  play: ({ canvasElement }) => tick(canvasElement, 3),
};
