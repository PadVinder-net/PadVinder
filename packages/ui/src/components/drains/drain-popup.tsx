import type { DrainCheckStatus } from "@padvinder/contracts";
import type { ReactNode } from "react";
import { Popup } from "react-map-gl/maplibre";
import { failedAttemptText, lastCheckAgeText } from "../../lib/drain-checks";
import { streetText, transectsText } from "../../lib/drains";
import { StatusChip } from "../drain-check/status-chip";
import type { MapPosition } from "../map/map-types";

export type DrainPopupProps = {
  drain: {
    municipalId: string;
    street: string | null;
    houseNumber: string | null;
    type: string | null;
    transectNames: string[];
    position: MapPosition;
    checkStatus: DrainCheckStatus;
  };
  /** The moment the age is counted from; a story fixes it. */
  now?: Date;
  onClose(): void;
};

/** A popup over the map at the drain. Only for a `MapView` child, so only in the map entry. */
export function DrainPopup({ drain, now = new Date(), onClose }: DrainPopupProps) {
  const failedAttempt = failedAttemptText(drain.checkStatus, now);
  return (
    <Popup
      longitude={drain.position.longitude}
      latitude={drain.position.latitude}
      anchor="bottom"
      offset={12}
      // MapLibre's 240 px would push the address under the number.
      maxWidth="22rem"
      // Styles the close button in styles.css.
      className="drain-popup"
      closeButton
      closeOnClick={false}
      // MapLibre focuses the close button when a popup opens, which draws a focus ring on it.
      focusAfterOpen={false}
      onClose={onClose}
    >
      <div className="text-sm text-foreground">
        {/* Clear of the close button in the top right corner. */}
        <p className="flex flex-wrap items-baseline gap-x-4 pr-8">
          <span className="font-bold">{drain.municipalId}</span>
          <span>{streetText(drain.street, drain.houseNumber)}</span>
        </p>
        <dl className="mt-2 grid grid-cols-[auto_minmax(0,1fr)] items-baseline gap-x-4 gap-y-1">
          {drain.type !== null && <Detail name="Type">{drain.type}</Detail>}
          <Detail name="Trajecten">{transectsText(drain.transectNames)}</Detail>
          <Detail name="Status">
            <StatusChip status={drain.checkStatus.status} />
          </Detail>
          <Detail name="Laatste controle">
            {lastCheckAgeText(drain.checkStatus.lastCheckedAt, now)}
          </Detail>
          {failedAttempt !== null && <Detail name="Laatste poging">{failedAttempt}</Detail>}
        </dl>
      </div>
    </Popup>
  );
}

function Detail({ name, children }: { name: string; children: ReactNode }) {
  return (
    <>
      <dt className="text-muted-foreground">{name}</dt>
      <dd>{children}</dd>
    </>
  );
}
