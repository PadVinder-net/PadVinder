import type { DrainCheckStatus } from "@padvinder/contracts";
import { Popup } from "react-map-gl/maplibre";
import { useLayoutEffect, useRef, type ReactNode } from "react";
import { streetText } from "../../lib/drains";
import type { MapPosition } from "../map/map-types";
import { DrainDetails } from "./drain-details";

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
  /** Under the details: the portal's link `Bekijk put` to the drain's page (packages/ui has no router). */
  link?: ReactNode;
  onClose(): void;
};

/** A popup over the map at the drain. Only for a `MapView` child, so only in the map entry. */
export function DrainPopup({ drain, now = new Date(), link, onClose }: DrainPopupProps) {
  // react-map-gl removes the popup in its own cleanup, which fires `onClose` too. A page leaving
  // through the link must not then "close" the drain on the next page's address. A layout cleanup
  // here runs before that passive cleanup of the child.
  const unmounted = useRef(false);
  useLayoutEffect(() => {
    unmounted.current = false;
    return () => {
      unmounted.current = true;
    };
  }, []);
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
      onClose={() => {
        if (!unmounted.current) onClose();
      }}
    >
      <div className="text-sm text-foreground">
        {/* Clear of the close button in the top right corner. */}
        <p className="flex flex-wrap items-baseline gap-x-4 pr-8">
          <span className="font-bold">{drain.municipalId}</span>
          <span>{streetText(drain.street, drain.houseNumber)}</span>
        </p>
        <DrainDetails drain={drain} now={now} className="mt-2" />
        {link !== undefined && <div className="mt-2">{link}</div>}
      </div>
    </Popup>
  );
}
