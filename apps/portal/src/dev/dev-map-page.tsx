import {
  MapView,
  mapBounds,
  mapFixtureDrains,
  mapFixtureLegend,
  mapFixtureTransects,
  type MapTarget,
} from "@padvinder/ui/map";
import { useState } from "react";

const bounds = mapBounds({ drains: mapFixtureDrains, transects: mapFixtureTransects })!;
const view = { bounds };

/** Dev server only: the map with made-up drains and transects, outside the login. */
export default function DevMapPage() {
  const [hovered, setHovered] = useState<MapTarget | null>(null);
  const [selected, setSelected] = useState<MapTarget | null>(null);
  return (
    <div className="h-dvh w-full">
      <MapView
        ariaLabel="Kaart"
        view={view}
        drains={mapFixtureDrains}
        transects={mapFixtureTransects}
        legend={mapFixtureLegend}
        hovered={hovered}
        selected={selected}
        onHover={setHovered}
        onSelect={setSelected}
        instructions={
          selected ? `Geselecteerd: ${selected.kind} ${selected.id}` : "Klik op een put of traject."
        }
        ref={(ref) => {
          // For the end-to-end test only; this page exists under the dev server alone.
          (window as unknown as { padvinderDevMap?: unknown }).padvinderDevMap = ref?.getMap();
        }}
      />
    </div>
  );
}
