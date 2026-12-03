import type { Meta, StoryObj } from "@storybook/react-vite";
import { FailureReasons } from "./failure-reasons";

const meta = {
  title: "FailureReasons",
  component: FailureReasons,
  args: { reason: null, text: "", onChange: () => {} },
} satisfies Meta<typeof FailureReasons>;
export default meta;

type Story = StoryObj<typeof meta>;

export const Default: Story = {};
export const Other: Story = { args: { reason: "other", text: "" } };
