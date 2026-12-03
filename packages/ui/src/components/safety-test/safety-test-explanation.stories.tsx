import { SAFETY_TEST } from "@padvinder/contracts";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { SafetyTestExplanation } from "./safety-test-explanation";

const meta = {
  title: "SafetyTest/Explanation",
  component: SafetyTestExplanation,
  args: { explanation: SAFETY_TEST.explanation, onNext: () => {}, onClose: () => {} },
  parameters: { layout: "fullscreen" },
  decorators: [
    (Story) => (
      // The transform makes the screen's fixed position relative to this phone-sized box.
      <div className="h-[844px] w-[390px] [transform:translateZ(0)]">
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof SafetyTestExplanation>;
export default meta;

export const Default: StoryObj<typeof meta> = {};
