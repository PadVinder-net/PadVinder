import type { Meta, StoryObj } from "@storybook/react-vite";
import { SafetyTestActionSheet } from "./safety-test-action-sheet";

const meta = {
  title: "SafetyTest/ActionSheet",
  component: SafetyTestActionSheet,
  args: { onStart: () => {}, onLater: () => {} },
  parameters: { layout: "fullscreen" },
  decorators: [
    (Story) => (
      <div className="h-[844px] max-w-[390px]">
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof SafetyTestActionSheet>;
export default meta;

export const Default: StoryObj<typeof meta> = {};
