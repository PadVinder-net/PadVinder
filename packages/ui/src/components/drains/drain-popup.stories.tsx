import type { Meta, StoryObj } from "@storybook/react-vite";
import { mapBounds } from "../map/features";
import { mapFixtureDrains } from "../map/fixtures";
import { MapView } from "../map/map-view";
import { checkFixtureNow } from "../drain-check/fixtures";
import { DrainPopup } from "./drain-popup";
import { drainTableFixture } from "./fixtures";

const bounds = mapBounds({ drains: mapFixtureDrains });
if (!bounds) throw new Error("The fixture has no drains.");

const meta = {
  title: "DrainPopup",
  component: DrainPopup,
  parameters: { visualViewport: { width: 1024, height: 768 } },
  decorators: [
    (Story) => (
      <div style={{ width: 1024, height: 768 }}>
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof DrainPopup>;
export default meta;

type Story = StoryObj<typeof meta>;

export const OnTheMap: Story = {
  args: {
    drain: {
      municipalId: "VBS-001",
      street: "Esdoornlaan",
      houseNumber: "14",
      type: "kolk rond",
      transectNames: ["Rondje Noord"],
      position: { longitude: 5.174208, latitude: 52.031139 },
      checkStatus: drainTableFixture[0]!.checkStatus,
    },
    now: checkFixtureNow,
    // Putten passes React Router's Link; the story has no router.
    link: (
      <a href="#drain" className="font-medium underline">
        Bekijk put
      </a>
    ),
    onClose: () => {},
  },
  render: (args) => (
    <MapView
      ariaLabel="Kaart van de putten"
      view={{ bounds, padding: 96 }}
      drains={mapFixtureDrains}
      selected={{ kind: "drain", id: "drain-noord-1" }}
    >
      <DrainPopup {...args} />
    </MapView>
  ),
};

const failedLater = drainTableFixture.find((drain) => drain.municipalId === "VBS-002");
if (!failedLater) throw new Error("The fixture has no drain VBS-002.");

export const WithFailedAttempt: Story = {
  args: {
    ...OnTheMap.args,
    drain: { ...OnTheMap.args.drain, municipalId: "VBS-002", checkStatus: failedLater.checkStatus },
  },
  render: OnTheMap.render,
};
