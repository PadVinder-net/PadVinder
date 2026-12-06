import type { Meta, StoryObj } from "@storybook/react-vite";
import { MAP_FIXTURE_CENTER } from "./base-map";
import { TextButton } from "../text-button";
import { mapBounds } from "./features";
import {
  mapFixtureDrains,
  mapFixtureEditorDrains,
  mapFixtureEditorTransects,
  mapFixtureImportChanges,
  mapFixtureImportLegend,
  mapFixtureLegend,
  mapFixtureRoundDrains,
  mapFixtureTransects,
} from "./fixtures";
import type { MapBounds, MapInitialView } from "./map-types";
import { MapView } from "./map-view";

type Viewport = { width: number; height: number };
const desktop: Viewport = { width: 1024, height: 768 };

const meta = {
  title: "MapView",
  component: MapView,
  parameters: { visualViewport: desktop },
  decorators: [
    (Story, { parameters }) => {
      const viewport = (parameters.visualViewport as Viewport | undefined) ?? desktop;
      // A map fills its parent, so the parent has the viewport's size.
      return (
        <div style={{ width: viewport.width, height: viewport.height }}>
          <Story />
        </div>
      );
    },
  ],
} satisfies Meta<typeof MapView>;
export default meta;

type Story = StoryObj<typeof meta>;

function fit(bounds: MapBounds | null): MapInitialView {
  if (!bounds) throw new Error("A story's fixture has no positions.");
  return { bounds, padding: 48 };
}

const center: MapInitialView = { center: MAP_FIXTURE_CENTER, zoom: 16.5 };

// No styleUrl: the define of Storybook and the visual tests gives the fixture.
export const BaseMap: Story = {
  args: { view: center },
};

const editorInstructions = (
  <>
    <p>
      Klik op de kaart om punten te zetten. De lijn volgt straten en paden. Waar geen weg is, trekt
      hij een rechte lijn.
    </p>
    <div className="flex">
      <TextButton>Ongedaan maken</TextButton>
      <TextButton>Opnieuw</TextButton>
    </div>
  </>
);

export const Overlays: Story = {
  args: { view: center, legend: mapFixtureLegend, instructions: editorInstructions },
};

const drainsArgs = {
  view: fit(mapBounds({ drains: mapFixtureDrains, transects: mapFixtureTransects })),
  ariaLabel: "Kaart van de putten",
  drains: mapFixtureDrains,
  transects: mapFixtureTransects,
  legend: mapFixtureLegend,
};

export const Drains: Story = { args: drainsArgs };

export const HoveredAndSelected: Story = {
  args: {
    ...drainsArgs,
    hovered: { kind: "drain", id: "drain-station-2" },
    selected: { kind: "drain", id: "drain-noord-2" },
  },
};

export const HoveredTransect: Story = {
  args: { ...drainsArgs, hovered: { kind: "transect", id: "transect-station" } },
};

export const RoundMap: Story = {
  args: {
    view: fit(mapBounds({ drains: mapFixtureRoundDrains, transects: mapFixtureTransects })),
    ariaLabel: "Kaart van de ronde",
    drains: mapFixtureRoundDrains,
    transects: mapFixtureTransects.slice(0, 1),
  },
};

const editorWaypoints = [
  { longitude: 5.17388, latitude: 52.03091 },
  { longitude: 5.17527, latitude: 52.0316 },
  { longitude: 5.17717, latitude: 52.03231 },
];

export const TransectEditor: Story = {
  args: {
    waypoints: editorWaypoints,
    onMapClick: (position, metersPerPixel) => console.log("map click", position, metersPerPixel),
    onMapPointerMove: (position, metersPerPixel) =>
      console.log("pointer", position, metersPerPixel),
    // The leg the next click would add, from the last waypoint (made up).
    previewLine: {
      line: [
        [5.17717, 52.03231],
        [5.1779, 52.0327],
        [5.1786, 52.0325],
      ],
      color: mapFixtureEditorTransects[0]!.color,
    },
    view: fit(mapBounds({ drains: mapFixtureEditorDrains, transects: mapFixtureEditorTransects })),
    drains: mapFixtureEditorDrains,
    transects: mapFixtureEditorTransects,
    legend: mapFixtureLegend.slice(0, 1),
    instructions: editorInstructions,
  },
};

export const ImportChanges: Story = {
  args: {
    view: fit(mapBounds({ importChanges: mapFixtureImportChanges })),
    importChanges: mapFixtureImportChanges,
    legend: mapFixtureImportLegend,
  },
};

export const Phone: Story = {
  args: drainsArgs,
  parameters: { visualViewport: { width: 390, height: 844 } },
};

/** The app's map: turned, with the compass above a button of the app, and a location. */
export const PhoneOptions: Story = {
  args: {
    phone: true,
    view: { center: MAP_FIXTURE_CENTER, zoom: 16, bearing: 30 },
    ariaLabel: "Kaart van putten en puttenroutes",
    drains: mapFixtureDrains,
    transects: mapFixtureTransects,
    location: {
      position: { longitude: MAP_FIXTURE_CENTER.longitude, latitude: MAP_FIXTURE_CENTER.latitude },
      accuracyM: 40,
    },
    controls: (
      <button
        type="button"
        aria-label="Mijn locatie"
        className="flex size-11 items-center justify-center rounded-full bg-white shadow-md"
      >
        <span className="size-3 rounded-full bg-blue-600" />
      </button>
    ),
  },
  parameters: { visualViewport: { width: 390, height: 844 } },
};
