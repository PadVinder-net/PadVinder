import { useAppMap } from "@padvinder/api-client";
import type { RoundDetail } from "@padvinder/contracts";
import { LocationButton } from "@padvinder/ui";
import {
  MapView,
  mapBounds,
  type MapBounds,
  type MapDrain,
  type MapInitialView,
  type MapLocation,
  type MapRef,
  type MapTarget,
  type MapTransect,
} from "@padvinder/ui/map";
import { useMemo, useRef, useState } from "react";
import type { PositionState } from "../../hooks/use-position";
import { mapDrainsOf } from "../map/map-data";

/** The padding around the route when the map opens fitted to it. */
const FIT_PADDING = 40;

/** Where the map opens for a route without a line or drains: the Netherlands. */
const NETHERLANDS: MapBounds = [3.2, 50.7, 7.3, 53.6];

export type RoundMapProps = {
  detail: RoundDetail;
  nextDrainId: string | null;
  position: { state: PositionState; start(): void };
  selectedDrainId?: string | null;
  onSelectDrain(drainId: string): void;
};

/**
 * The round's map: the route's line, its drains numbered in walking order with the next one
 * marked, the organization's other drains as on the Kaart tab, and the person's position. It fits
 * the route once and then follows nothing by itself; Mijn locatie brings the dot to the middle.
 */
export function RoundMap({
  detail,
  nextDrainId,
  position,
  selectedDrainId = null,
  onSelectDrain,
}: RoundMapProps) {
  const appMap = useAppMap().data;
  const mapInstance = useRef<MapRef | null>(null);

  const transect = useMemo(
    (): MapTransect => ({
      id: detail.transect.id,
      line: detail.transect.line.coordinates,
      color: detail.transect.color,
    }),
    [detail.transect],
  );
  const transects = useMemo(() => [transect], [transect]);
  const drains = useMemo((): MapDrain[] => {
    const routeIds = new Set(detail.drains.map((drain) => drain.id));
    const others = appMap
      ? mapDrainsOf({
          organizations: appMap.organizations.filter(
            (organization) => organization.id === detail.round.organizationId,
          ),
        }).filter((drain) => !routeIds.has(drain.id))
      : [];
    const route = detail.drains.map((drain): MapDrain => ({
      id: drain.id,
      position: { longitude: drain.longitude, latitude: drain.latitude },
      variant: "numbered",
      color: detail.transect.color,
      ...(drain.position === null ? {} : { number: drain.position }),
      next: drain.id === nextDrainId,
    }));
    return [...others, ...route];
  }, [appMap, detail, nextDrainId]);

  // Read once: the map fits the route when it opens and keeps its view after that.
  const [view] = useState((): MapInitialView => ({
    bounds:
      mapBounds({ transects: [transect] }) ??
      mapBounds({ drains: drains.filter((drain) => drain.variant === "numbered") }) ??
      NETHERLANDS,
    padding: FIT_PADDING,
  }));

  const shown = position.state.status === "showing" ? position.state.position : null;
  const location = useMemo(
    (): MapLocation | null =>
      shown && {
        position: { longitude: shown.longitude, latitude: shown.latitude },
        accuracyM: shown.accuracyM,
      },
    [shown],
  );
  const buttonState =
    position.state.status === "waiting" || position.state.status === "showing"
      ? position.state.status
      : "off";
  const onLocationTap = () => {
    if (shown === null) {
      position.start();
      return;
    }
    mapInstance.current?.easeTo({ center: { lng: shown.longitude, lat: shown.latitude } });
  };

  const selected: MapTarget | null =
    selectedDrainId === null ? null : { kind: "drain", id: selectedDrainId };
  return (
    <MapView
      ref={mapInstance}
      phone
      ariaLabel="Kaart van de ronde"
      view={view}
      drains={drains}
      transects={transects}
      selected={selected}
      onSelect={(target) => {
        if (target.kind === "drain") onSelectDrain(target.id);
      }}
      location={location}
      controls={<LocationButton state={buttonState} onClick={onLocationTap} />}
    />
  );
}
