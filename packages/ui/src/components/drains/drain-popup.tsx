import { Popup } from "react-map-gl/maplibre";
import { streetText, transectsText } from "../../lib/drains";
import type { MapPosition } from "../map/map-types";

export type DrainPopupProps = {
  drain: {
    municipalId: string;
    street: string | null;
    houseNumber: string | null;
    type: string | null;
    transectNames: string[];
    position: MapPosition;
  };
  onClose(): void;
};

/** A popup over the map at the drain. Only for a `MapView` child, so only in the map entry. */
export function DrainPopup({ drain, onClose }: DrainPopupProps) {
  return (
    <Popup
      longitude={drain.position.longitude}
      latitude={drain.position.latitude}
      anchor="bottom"
      offset={12}
      closeButton
      closeOnClick={false}
      // MapLibre focuses the close button when a popup opens, which draws a focus ring on it.
      focusAfterOpen={false}
      onClose={onClose}
    >
      <div className="space-y-0.5 text-sm text-foreground">
        <p className="font-bold">{drain.municipalId}</p>
        <p>{streetText(drain.street, drain.houseNumber)}</p>
        {drain.type !== null && <p>Type: {drain.type}</p>}
        <p>Trajecten: {transectsText(drain.transectNames)}</p>
      </div>
    </Popup>
  );
}
