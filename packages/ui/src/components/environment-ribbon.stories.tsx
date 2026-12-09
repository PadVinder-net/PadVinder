import type { Meta, StoryObj } from "@storybook/react-vite";
import { EnvironmentRibbon } from "./environment-ribbon";

const meta = {
  title: "EnvironmentRibbon",
  component: EnvironmentRibbon,
  args: { environment: "staging" },
  decorators: [
    (Story) => (
      <div className="min-h-40 p-4 text-lg">
        <h1 className="text-2xl font-bold">Putten</h1>
        <p>De inhoud van de pagina loopt onder het lint door.</p>
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof EnvironmentRibbon>;
export default meta;

type Story = StoryObj<typeof meta>;

export const Staging: Story = {};

export const Compact: Story = { args: { compact: true } };
