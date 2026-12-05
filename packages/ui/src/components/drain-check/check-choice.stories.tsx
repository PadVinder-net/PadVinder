import type { Meta, StoryObj } from "@storybook/react-vite";
import { CheckChoice } from "./check-choice";

const meta = {
  title: "CheckChoice",
  component: CheckChoice,
  args: {
    municipalId: "A-1042",
    street: "Dorpsstraat",
    lastCheck: "Laatste controle gisteren",
    busy: false,
    onAnimals: () => {},
    onEmpty: () => {},
    onFailed: () => {},
  },
} satisfies Meta<typeof CheckChoice>;
export default meta;

type Story = StoryObj<typeof meta>;

export const New: Story = {};
export const Edit: Story = { args: { current: "empty" } };
export const Saving: Story = { args: { busy: true, pending: "empty" } };
