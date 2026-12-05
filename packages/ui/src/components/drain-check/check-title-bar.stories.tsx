import type { Meta, StoryObj } from "@storybook/react-vite";
import { CheckTitleBar } from "./check-title-bar";

const meta = {
  title: "CheckTitleBar",
  component: CheckTitleBar,
  args: {
    left: { label: "Terug", onClick: () => {} },
    title: "Dieren",
    right: { label: "Bewaar", onClick: () => {} },
  },
} satisfies Meta<typeof CheckTitleBar>;
export default meta;

export const Default: StoryObj<typeof meta> = {};

export const Saving: StoryObj<typeof meta> = {
  args: {
    left: { label: "Terug", onClick: () => {}, disabled: true },
    right: { label: "Bewaar", onClick: () => {}, pending: true },
  },
};
