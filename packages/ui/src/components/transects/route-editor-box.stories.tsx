import type { Meta, StoryObj } from "@storybook/react-vite";
import { transectTooManyPointsMessage } from "../../lib/messages";
import { RouteEditorBox } from "./route-editor-box";

const meta = {
  title: "RouteEditorBox",
  component: RouteEditorBox,
  args: {
    status: "ready",
    canUndo: true,
    onUndo: () => {},
    onStartOver: () => {},
    onRetry: () => {},
  },
} satisfies Meta<typeof RouteEditorBox>;
export default meta;

type Story = StoryObj<typeof meta>;

export const Loading: Story = { args: { status: "loading", canUndo: false } };
export const Ready: Story = {};
export const Failed: Story = { args: { status: "failed", canUndo: false } };
export const Limit: Story = { args: { limitMessage: transectTooManyPointsMessage } };
