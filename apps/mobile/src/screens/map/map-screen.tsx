import type { AppMap } from "@padvinder/contracts";
import { useAppMap, useMe } from "@padvinder/api-client";
import {
  Button,
  DrainSheet,
  LocationButton,
  LocationIntroSheet,
  MapNotice,
  TransectSheet,
} from "@padvinder/ui";
import {
  MapView,
  mapBounds,
  type MapInitialView,
  type MapLocation,
  type MapRef,
  type MapTarget,
} from "@padvinder/ui/map";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useNavigate } from "react-router";
import { useFieldQueue } from "../../lib/field-queue/field-queue-provider";
import { knownChecks } from "../../lib/known-checks";
import { useSafetyGate } from "../../safety/safety-gate";
import { useStartRound } from "../round/use-start-round";
import { locationAllowed } from "../../hooks/location-allowed";
import { usePosition, type PositionState } from "../../hooks/use-position";
import { locationIntroShown, markLocationIntroShown } from "./location-intro";
import { MapSpinner } from "./map-spinner";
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

/** The zoom the map moves to for the person's first position: street level, unless closer. */
const LOCATION_ZOOM = 16;

/**
 * How far above the sheet (or the bottom of the map) the location message sits, so it stays
 * clear of the controls in the bottom right corner: the attribution (20 px), MapLibre's margin
 * (10), Mijn locatie (44), the gap (8) and the compass (44, while the map is turned) end at
 * 126 px, and the bar keeps 10 px above that.
 */
const NOTICE_CLEARANCE_PX = 136;

const LOCATION_MESSAGES = {
  denied:
    "PadVinder mag je locatie niet gebruiken. Zet locatie aan voor PadVinder in de instellingen van je telefoon.",
  unavailable: "Je locatie is nu niet te vinden. Probeer het later opnieuw.",
} as const;

/** The button shows only off, waiting or showing; a refusal leaves it as it was before the tap. */
function buttonStateOf(state: PositionState): "off" | "waiting" | "showing" {
  return state.status === "waiting" || state.status === "showing" ? state.status : "off";
}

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
          <MapWithSheets
            map={map}
            fetching={query.isFetching}
            userId={userId}
            noRoutes={empty === "noRoutes"}
          />
        )
      ) : query.isError ? (
        <div className="flex flex-col gap-4 p-4 text-lg">
          <p role="alert">De putten kunnen nu niet laden. Probeer het later opnieuw.</p>
          <Button size="lg" className="h-14 w-full text-lg" onClick={() => void query.refetch()}>
            Probeer opnieuw
          </Button>
        </div>
      ) : (
        <MapSpinner />
      )}
    </section>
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
  fetching,
  userId,
  noRoutes,
}: {
  map: AppMap;
  /** True while an answer is on its way, such as the refetch each time the tab opens. */
  fetching: boolean;
  userId: string | null;
  noRoutes: boolean;
}) {
  const { selected, open: openSelection, close: closeSelection } = useMapSelection();
  const { state: positionState, start, dismiss } = usePosition();
  const navigate = useNavigate();
  const { requireClearance } = useSafetyGate();
  const { items } = useFieldQueue();
  const { start: startRound, sheet: startSheet } = useStartRound();
  const [introOpen, setIntroOpen] = useState(false);
  const mapInstance = useRef<MapRef | null>(null);
  /** Set by a tap that asks for the position: the first position then moves the map, once. */
  const centerOnNextPosition = useRef(false);

  // A drain or route sheet takes the sheet's place from the intro.
  const open = useCallback(
    (target: MapTarget) => {
      setIntroOpen(false);
      openSelection(target);
    },
    [openSelection],
  );
  const close = useCallback(
    (options?: { replace?: boolean }) => {
      setIntroOpen(false);
      closeSelection(options);
    },
    [closeSelection],
  );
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

  // Keeps the map for Mijn locatie, and the view for the next visit, per account, whenever the
  // map comes to rest.
  const mapRef = useCallback(
    (ref: MapRef | null) => {
      mapInstance.current = ref;
      if (ref === null) return;
      if (userId === null) {
        return () => {
          mapInstance.current = null;
        };
      }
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
        mapInstance.current = null;
      };
    },
    [userId],
  );

  const shown = positionState.status === "showing" ? positionState.position : null;
  const location = useMemo(
    (): MapLocation | null =>
      shown && {
        position: { longitude: shown.longitude, latitude: shown.latitude },
        accuracyM: shown.accuracyM,
      },
    [shown],
  );

  // The first position after a tap that asked moves the map to it; later ones move only the dot.
  useEffect(() => {
    const map = mapInstance.current;
    if (shown === null || !centerOnNextPosition.current || map === null) return;
    centerOnNextPosition.current = false;
    map.easeTo({
      center: { lng: shown.longitude, lat: shown.latitude },
      zoom: Math.max(map.getZoom(), LOCATION_ZOOM),
    });
  }, [shown]);

  /** Shows the position, or brings the dot back to the middle when it shows already. */
  const showPosition = () => {
    if (shown !== null) {
      mapInstance.current?.easeTo({ center: { lng: shown.longitude, lat: shown.latitude } });
      return;
    }
    dismiss();
    centerOnNextPosition.current = true;
    start();
  };

  const onLocationTap = () => {
    // While the dot shows or is on its way, the person has accepted already: never the intro.
    const asking = positionState.status === "waiting" || positionState.status === "showing";
    if (asking || locationIntroShown()) {
      showPosition();
      return;
    }
    closeSelection();
    setIntroOpen(true);
  };

  // A phone that gave a position before shows the dot at once, with no tap and no intro, on
  // mount and each time the page becomes visible again (the watch stops while it is hidden).
  useEffect(() => {
    const startIfAllowed = () => {
      if (locationAllowed()) start();
    };
    const onVisibility = () => {
      if (document.visibilityState === "visible") startIfAllowed();
    };
    startIfAllowed();
    document.addEventListener("visibilitychange", onVisibility);
    return () => document.removeEventListener("visibilitychange", onVisibility);
  }, [start]);

  const sheet = sheetOf(map, selected);
  // An ID the answer lacks (a stale link, or gone after a refetch) opens nothing and leaves the
  // address; in place, so a repeated render can never go back twice. Only against a fresh answer:
  // a cached one may predate a route just made, which the refetch on opening the tab brings.
  const missing = selected !== null && sheet === null && !fetching;
  useEffect(() => {
    if (missing) closeSelection({ replace: true });
  }, [missing, closeSelection]);

  const [sheetHeight, setSheetHeight] = useState(0);
  const organizationName = (name: string) => (map.organizations.length > 1 ? name : undefined);
  const selectedTarget: MapTarget | null = sheet ? { kind: sheet.kind, id: selected!.id } : null;

  let sheetElement: ReactNode = null;
  if (startSheet) {
    sheetElement = startSheet;
  } else if (introOpen) {
    sheetElement = (
      <LocationIntroSheet
        onAccept={() => {
          markLocationIntroShown();
          setIntroOpen(false);
          showPosition();
        }}
        onDecline={() => {
          markLocationIntroShown();
          setIntroOpen(false);
        }}
        onHeight={setSheetHeight}
      />
    );
  } else if (sheet?.kind === "drain") {
    sheetElement = (
      <DrainSheet
        drain={sheet.drain}
        organizationName={organizationName(sheet.organization.name)}
        ownChecks={knownChecks(sheet.drain.ownChecks, items, new Date()).filter(
          (known) => known.drainId === sheet.drain.id,
        )}
        onCheck={() => requireClearance(() => void navigate(`/check/${sheet.drain.id}`))}
        onEditCheck={(checkId) => void navigate(`/checks/${checkId}/edit`)}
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
        onStartRound={() => startRound(sheet.transect)}
        onClose={() => close()}
        onHeight={setSheetHeight}
      />
    );
  }

  const message =
    positionState.status === "denied" || positionState.status === "unavailable"
      ? LOCATION_MESSAGES[positionState.status]
      : null;

  return (
    <div className="relative h-[calc(100dvh-3.5rem-env(safe-area-inset-bottom)-var(--connection-bar-height,0px))]">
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
        location={location}
        controls={<LocationButton state={buttonStateOf(positionState)} onClick={onLocationTap} />}
      />
      {noRoutes && (
        <p className="absolute inset-x-0 top-0 z-10 bg-white/95 px-4 py-3 text-base font-medium shadow">
          Je werkgroepen hebben nog geen puttenroutes.
        </p>
      )}
      {message && (
        <div
          className="absolute inset-x-4 z-20"
          style={{ bottom: (sheetElement ? sheetHeight : 0) + NOTICE_CLEARANCE_PX }}
        >
          <MapNotice onClose={dismiss}>{message}</MapNotice>
        </div>
      )}
      {sheetElement}
    </div>
  );
}
