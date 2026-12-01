import type { Meta, StoryObj } from "@storybook/react-vite";
import { MAP_COLORS } from "./map-colors";
import { MapLegend } from "./map-legend";

const meta = { title: "MapLegend", component: MapLegend } satisfies Meta<typeof MapLegend>;
export default meta;

type Story = StoryObj<typeof meta>;

export const AllSymbols: Story = {
  args: {
    items: [
      { label: "Rondje Noord · 1,1 km", symbol: { kind: "line", color: "#1e88e5" } },
      { label: "Stationsroute · 650 m", symbol: { kind: "line", color: "#8e24aa" } },
      { label: "Put in Rondje Noord", symbol: { kind: "drain", color: "#1e88e5" } },
      { label: "niet in een traject", symbol: { kind: "drain", color: null } },
      {
        label: "ver van een straat",
        symbol: { kind: "drain", color: "#8e24aa", farFromStreet: true },
      },
      { label: "nieuw", symbol: { kind: "drain", color: MAP_COLORS.importNew } },
      { label: "gewijzigd", symbol: { kind: "drain", color: MAP_COLORS.importChanged } },
      { label: "ongewijzigd", symbol: { kind: "drain", color: MAP_COLORS.importUnchanged } },
      { label: "oude plek", symbol: { kind: "dashedRing", color: MAP_COLORS.importChanged } },
      {
        label: "niet meer in het bestand",
        symbol: { kind: "dashedRing", color: MAP_COLORS.importMissing },
      },
    ],
  },
};
