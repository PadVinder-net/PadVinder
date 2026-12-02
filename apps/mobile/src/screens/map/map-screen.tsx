import type { AppMap } from "@padvinder/contracts";
import { useAppMap, useMe } from "@padvinder/api-client";
import { Button, DrainSheet, TransectSheet } from "@padvinder/ui";
import {
  MapView,
  mapBounds,
  type MapInitialView,
  type MapRef,
  type MapTarget,
} from "@padvinder/ui/map";
import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import {
  emptyStateOf,
  findDrain,
  findTransect,
  mapDrainsOf,
  mapTransectsOf,
  startBounds,
} from "./map-data";
import { readRememberedView, writeRememberedView } from "./remembered-view";
import { useMapSelection, type MapSelection } from "./use-map-selection";

/** The padding around the routes or drains when the map opens fitted to them. */
const FIT_PADDING = 40;

/**
 * The Kaart tab: every drain of the person's organizations and their own routes, a sheet for the
 * tapped drain or route (kept in the address), and the texts for when there is nothing to show.
 * The data loads again each time the tab opens, and live events refetch it.
 */
export function MapScreen() {
  const query = useAppMap();
  const userId = useMe().data?.user.id ?? null;
  const map = query.data;
  const empty = map ? emptyStateOf(map) : null;

  return (
    <section className={empty === "noDrains" ? "p-4" : undefined}>
      <h1 className={empty === "noDrains" ? "mb-2 text-2xl font-bold" : "sr-only"}>Kaart</h1>
      {map ? (
        empty === "noDrains" ? (
          <p className="text-lg">Er staan nog geen putten op de kaart.</p>
        ) : (
          <MapWithSheets map={map} userId={userId} noRoutes={empty === "noRoutes"} />
        )
      ) : query.isError ? (
        <div className="flex flex-col gap-4 p-4 text-lg">
          <p role="alert">De putten kunnen nu niet laden. Probeer het later opnieuw.</p>
          <Button size="lg" className="h-14 w-full text-lg" onClick={() => void query.refetch()}>
            Probeer opnieuw
          </Button>
        </div>
      ) : (
        <Spinner />
      )}
    </section>
  );
}

function Spinner() {
  return (
    <div role="status" aria-label="De kaart laadt" className="flex justify-center p-8">
      <span
        aria-hidden="true"
        className="size-8 animate-spin rounded-full border-4 border-gray-300 border-t-primary"
      />
    </div>
  );
}

/** The selection, if the answer holds it. */
function sheetOf(map: AppMap, selected: MapSelection | null) {
  if (selected === null) return null;
  if (selected.kind === "drain") {
    const found = findDrain(map, selected.id);
    return found && { kind: "drain" as const, ...found };
  }
  const found = findTransect(map, selected.id);
  return found && { kind: "transect" as const, ...found };
}

function MapWithSheets({
  map,
  userId,
  noRoutes,
}: {
  map: AppMap;
  userId: string | null;
  noRoutes: boolean;
}) {
  const { selected, open, close } = useMapSelection();
  const drains = useMemo(() => mapDrainsOf(map), [map]);
  const transects = useMemo(() => mapTransectsOf(map), [map]);
  // Read once: the map mounts once and keeps its view through refetches.
  const [view] = useState((): MapInitialView => {
    const drainBounds = mapBounds({ drains }) ?? startBounds(map);
    const remembered = userId === null ? null : readRememberedView(userId, drainBounds);
    if (remembered) {
      return {
        center: { longitude: remembered.longitude, latitude: remembered.latitude },
        zoom: remembered.zoom,
      };
    }
    return { bounds: startBounds(map), padding: FIT_PADDING };
  });

  // Keeps the view for the next visit, per account, whenever the map comes to rest.
  const mapRef = useCallback(
    (ref: MapRef | null) => {
      if (ref === null || userId === null) return;
      const onMoveEnd = () => {
        const center = ref.getCenter();
        writeRememberedView(userId, {
          longitude: center.lng,
          latitude: center.lat,
          zoom: ref.getZoom(),
        });
      };
      ref.on("moveend", onMoveEnd);
      return () => {
        ref.off("moveend", onMoveEnd);
      };
    },
    [userId],
  );

  const sheet = sheetOf(map, selected);
  // An ID the answer lacks (a stale link, or gone after a refetch) opens nothing and leaves the
  // address; in place, so a repeated render can never go back twice.
  const missing = selected !== null && sheet === null;
  useEffect(() => {
    if (missing) close({ replace: true });
  }, [missing, close]);

  const [sheetHeight, setSheetHeight] = useState(0);
  const organizationName = (name: string) => (map.organizations.length > 1 ? name : undefined);
  const selectedTarget: MapTarget | null = sheet ? { kind: sheet.kind, id: selected!.id } : null;

  let sheetElement: ReactNode = null;
  if (sheet?.kind === "drain") {
    sheetElement = (
      <DrainSheet
        drain={sheet.drain}
        organizationName={organizationName(sheet.organization.name)}
        onOpenTransect={(id) => open({ kind: "transect", id })}
        onClose={() => close()}
        onHeight={setSheetHeight}
      />
    );
  } else if (sheet?.kind === "transect") {
    sheetElement = (
      <TransectSheet
        transect={sheet.transect}
        organizationName={organizationName(sheet.organization.name)}
        onClose={() => close()}
        onHeight={setSheetHeight}
      />
    );
  }

  return (
    <div className="relative h-[calc(100dvh-3.5rem-env(safe-area-inset-bottom))]">
      <MapView
        ref={mapRef}
        phone
        ariaLabel="Kaart van putten en puttenroutes"
        view={view}
        drains={drains}
        transects={transects}
        selected={selectedTarget}
        onSelect={open}
        onBackgroundClick={() => close()}
        bottomInset={sheetElement ? sheetHeight : undefined}
      />
      {noRoutes && (
        <p className="absolute inset-x-0 top-0 z-10 bg-white/95 px-4 py-3 text-base font-medium shadow">
          Je werkgroepen hebben nog geen puttenroutes.
        </p>
      )}
      {sheetElement}
    </div>
  );
}
