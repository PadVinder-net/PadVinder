import type { Meta, StoryObj } from "@storybook/react-vite";
import { checkFixtureNow } from "../drain-check/fixtures";
import { DrainDetails } from "./drain-details";
import { drainTableFixture } from "./fixtures";

const failedLater = drainTableFixture.find((drain) => drain.municipalId === "VBS-002");
if (!failedLater) throw new Error("The fixture has no drain VBS-002.");

const meta = {
  title: "DrainDetails",
  component: DrainDetails,
  args: {
    drain: {
      type: "kolk rond",
      transectNames: ["Rondje Noord"],
      checkStatus: drainTableFixture[0]!.checkStatus,
    },
    now: checkFixtureNow,
  },
  // As on the drain's page: a laptop, the details left of the map.
  parameters: { visualViewport: { width: 1280, height: 800 } },
  decorators: [
    (Story) => (
      <div className="max-w-xl p-4">
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof DrainDetails>;
export default meta;

type Story = StoryObj<typeof meta>;

export const InThePopup: Story = {};
export const OnThePage: Story = {
  args: {
    drain: {
      type: "kolk rond",
      transectNames: ["Rondje Noord", "Stationsroute"],
      checkStatus: failedLater.checkStatus,
      seasonCheckCount: 4,
      farFromStreet: true,
    },
  },
};
