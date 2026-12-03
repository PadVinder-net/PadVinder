import { SAFETY_TEST } from "@padvinder/contracts";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, userEvent, within } from "storybook/test";
import { SafetyTestQuestion } from "./safety-test-question";

const meta = {
  title: "SafetyTest/Question",
  component: SafetyTestQuestion,
  args: {
    question: SAFETY_TEST.questions[2]!,
    number: 3,
    total: SAFETY_TEST.questions.length,
    explanation: SAFETY_TEST.explanation,
    onCorrect: () => {},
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
} satisfies Meta<typeof SafetyTestQuestion>;
export default meta;

type Story = StoryObj<typeof meta>;

export const Unanswered: Story = {};

export const AnsweredWrong: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole("button", { name: "Ik trek het rooster er toch uit" }));
    await expect(canvas.getByText("Dat klopt niet. Lees deze stap nog eens:")).toBeVisible();
  },
};
