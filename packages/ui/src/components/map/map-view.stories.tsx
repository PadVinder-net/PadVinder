import type { Meta, StoryObj } from "@storybook/react-vite";
import { MAP_FIXTURE_CENTER } from "./base-map";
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
