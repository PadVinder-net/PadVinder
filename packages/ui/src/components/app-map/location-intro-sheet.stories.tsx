import type { Meta, StoryObj } from "@storybook/react-vite";
import { LocationIntroSheet } from "./location-intro-sheet";

const meta = {
  title: "AppMap/LocationIntroSheet",
  component: LocationIntroSheet,
  args: { onAccept: () => {}, onDecline: () => {} },
  parameters: { layout: "fullscreen" },
  decorators: [
    (Story) => (
      <div className="relative h-[844px] max-w-[390px] bg-gray-200">
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof LocationIntroSheet>;
export default meta;

export const Default: StoryObj<typeof meta> = {};
