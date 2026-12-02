import type { Meta, StoryObj } from "@storybook/react-vite";
import { MapNotice } from "./map-notice";

const meta = {
  title: "AppMap/MapNotice",
  component: MapNotice,
  args: {
    children:
      "PadVinder mag je locatie niet gebruiken. Zet locatie aan voor PadVinder in de instellingen van je telefoon.",
    onClose: () => {},
  },
  decorators: [
    (Story) => (
      <div className="flex h-[844px] max-w-[390px] items-end bg-gray-200 p-3">
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof MapNotice>;
export default meta;

export const Default: StoryObj<typeof meta> = {};
