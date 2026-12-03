import type { Meta, StoryObj } from "@storybook/react-vite";
import { DRAIN_TYPE_INSTRUCTIONS } from "../../lib/drain-type-instructions";
import { DrainTypeInstruction } from "./drain-type-instruction";

const meta = {
  title: "DrainTypeInstruction",
  component: DrainTypeInstruction,
  args: {
    type: "kolk rond",
    instruction: DRAIN_TYPE_INSTRUCTIONS["kolk rond"]!,
    onSkip: () => {},
    onNext: () => {},
  },
} satisfies Meta<typeof DrainTypeInstruction>;
export default meta;

export const Default: StoryObj<typeof meta> = {};
