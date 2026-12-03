import type { Meta, StoryObj } from "@storybook/react-vite";
import { SafetyClearanceDone } from "./safety-clearance-done";

const meta = {
  title: "SafetyTest/ClearanceDone",
  component: SafetyClearanceDone,
  args: { passedAt: "2026-12-03T10:00:00+01:00", season: 2027, onReadAgain: () => {} },
  decorators: [
    (Story) => (
      <div className="max-w-[390px] p-4">
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof SafetyClearanceDone>;
export default meta;

export const Default: StoryObj<typeof meta> = {};
