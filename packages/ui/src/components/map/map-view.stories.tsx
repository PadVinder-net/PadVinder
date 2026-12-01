import type { Meta, StoryObj } from "@storybook/react-vite";
import { MAP_FIXTURE_CENTER } from "./base-map";
import { TextButton } from "../text-button";
import { MapView } from "./map-view";

const viewport = { width: 1024, height: 768 };

const meta = {
  title: "MapView",
  component: MapView,
  parameters: { visualViewport: viewport },
  decorators: [
    (Story) => (
      // A map fills its parent, so the parent has the viewport's size.
      <div style={{ width: viewport.width, height: viewport.height }}>
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof MapView>;
export default meta;

type Story = StoryObj<typeof meta>;

// No styleUrl: the define of Storybook and the visual tests gives the fixture.
export const BaseMap: Story = {
  args: { view: { center: MAP_FIXTURE_CENTER, zoom: 16.5 } },
};

export const Overlays: Story = {
  args: {
    view: { center: MAP_FIXTURE_CENTER, zoom: 16.5 },
    legend: [
      { label: "Rondje Noord · 1,1 km", symbol: { kind: "line", color: "#1e88e5" } },
      { label: "Stationsroute · 650 m", symbol: { kind: "line", color: "#8e24aa" } },
      { label: "niet in een traject", symbol: { kind: "drain", color: null } },
      {
        label: "ver van een straat",
        symbol: { kind: "drain", color: "#8e24aa", farFromStreet: true },
      },
    ],
    instructions: (
      <>
        <p>
          Klik op de kaart om punten te zetten. De lijn volgt straten en paden. Waar geen weg is,
          trekt hij een rechte lijn.
        </p>
        <div className="flex">
          <TextButton>Ongedaan maken</TextButton>
          <TextButton>Opnieuw</TextButton>
        </div>
      </>
    ),
  },
};
