import type { Meta, StoryObj } from "@storybook/react-vite";
import { DrainFileIssues } from "./drain-file-issues";

const meta = {
  title: "DrainFileIssues",
  component: DrainFileIssues,
  args: {
    issues: [
      { path: "features.2.properties.id", code: "missing_id" },
      { path: "features.5.properties.id", code: "duplicate_id" },
      { path: "features.9.geometry", code: "outside_netherlands" },
    ],
  },
} satisfies Meta<typeof DrainFileIssues>;
export default meta;

type Story = StoryObj<typeof meta>;

export const Rows: Story = {};
