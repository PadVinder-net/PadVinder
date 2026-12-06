import type { RoundDetail } from "@padvinder/contracts";
import { LocationButton } from "@padvinder/ui";
import {
  MapView,
  mapBounds,
  type MapBounds,
  type MapCamera,
  type MapDrain,
  type MapInitialView,
  type MapLocation,
  type MapPosition,
  type MapRef,
  type MapTransect,
  pulseDrain,
  withMargin,
  zoomShowing,
} from "@padvinder/ui/map";
import { useEffect, useMemo, useRef, useState } from "react";
import type { PositionState } from "../../hooks/use-position";

/** Where the map opens for a route without a line or drains: the Netherlands. */
const NETHERLANDS: MapBounds = [3.2, 50.7, 7.3, 53.6];

/** The margin around the next drain and the person when the map moves to them. */
const NEXT_MARGIN = 0.1;

/** The closest the map comes when it moves to the next drain: its longer side shows this. */
const NEXT_MIN_SPAN_M = 100;

/**
 * The round's map as it was when the round screen closed for a check: it opens there again, and
 * moves to the next drain when that changed meanwhile. One round at a time.
 */
let remembered: { roundId: string; camera: MapCamera | null; nextDrainId: string | null } | null =
  null;

export type RoundMapProps = {
  detail: RoundDetail;
  nextDrainId: string | null;
  position: { state: PositionState; start(): void };
  /** Set anew on each tap of a drain, here or in the list: its marker grows briefly and back. */
  pulse?: { drainId: string } | null;
  onTapDrain?(drainId: string): void;
};

/**
 * The round's map: the route's line, its drains numbered in walking order with the next one
 * marked, and the person's position. Other drains stay off. The view stays on the route's box
 * with a margin. It fits the route when the round opens; when the next drain changes, it moves to
 * that drain and the person. Mijn locatie brings the dot to the middle.
 */
export function RoundMap({
  detail,
  nextDrainId,
  position,
  pulse = null,
  onTapDrain,
}: RoundMapProps) {
  const roundId = detail.round.id;
  const mapInstance = useRef<MapRef | null>(null);
  const [ready, setReady] = useState(false);

  const transect = useMemo(
    (): MapTransect => ({
      id: detail.transect.id,
      line: detail.transect.line.coordinates,
      color: detail.transect.color,
    }),
    [detail.transect],
  );
  const transects = useMemo(() => [transect], [transect]);
  const drains = useMemo(
    (): MapDrain[] =>
      detail.drains.map((drain): MapDrain => ({
        id: drain.id,
        position: { longitude: drain.longitude, latitude: drain.latitude },
        variant: "numbered",
        color: detail.transect.color,
        ...(drain.position === null ? {} : { number: drain.position }),
        next: drain.id === nextDrainId,
      })),
    [detail, nextDrainId],
  );

  // Read once: the map fits the route when it opens, and stays on its box after that.
  const [box] = useState((): MapBounds => {
    const route = mapBounds({ transects: [transect], drains });
    return route ? withMargin(route) : NETHERLANDS;
  });
  const [before] = useState(() => (remembered?.roundId === roundId ? remembered : null));
  const [view] = useState((): MapInitialView =>
    before?.camera ? before.camera : { bounds: box, padding: 0 },
  );
  const lastNext = useRef(before ? before.nextDrainId : nextDrainId);
  useEffect(() => {
    if (remembered?.roundId !== roundId) {
      remembered = { roundId, camera: null, nextDrainId: lastNext.current };
    }
  }, [roundId]);

  const shown = position.state.status === "showing" ? position.state.position : null;
  const location = useMemo(
    (): MapLocation | null =>
      shown && {
        position: { longitude: shown.longitude, latitude: shown.latitude },
        accuracyM: shown.accuracyM,
      },
    [shown],
  );
  const here = useRef<MapPosition | null>(null);
  here.current = location?.position ?? null;

  const drainPosition = (drainId: string): MapPosition | null => {
    const drain = detail.drains.find((one) => one.id === drainId);
    return drain ? { longitude: drain.longitude, latitude: drain.latitude } : null;
  };
  const drainPositionRef = useRef(drainPosition);
  drainPositionRef.current = drainPosition;

  useEffect(() => {
    if (!ready || lastNext.current === nextDrainId) return;
    lastNext.current = nextDrainId;
    if (remembered?.roundId === roundId) remembered.nextDrainId = nextDrainId;
    const map = mapInstance.current;
    const target = nextDrainId === null ? null : drainPositionRef.current(nextDrainId);
    if (!map || !target) return;
    const bounds = mapBounds({ waypoints: here.current ? [target, here.current] : [target] });
    if (!bounds) return;
    const container = map.getContainer();
    const maxZoom = zoomShowing(
      NEXT_MIN_SPAN_M,
      target.latitude,
      container.clientWidth,
      container.clientHeight,
    );
    map.fitBounds(withMargin(bounds, NEXT_MARGIN), { padding: 0, maxZoom });
  }, [ready, nextDrainId, roundId]);

  useEffect(() => {
    const map = mapInstance.current;
    if (ready && map && pulse !== null) pulseDrain(map.getMap(), pulse.drainId);
  }, [ready, pulse]);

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

  return (
    <MapView
      ref={mapInstance}
      phone
      ariaLabel="Kaart van de ronde"
      view={view}
      confineTo={box}
      drains={drains}
      transects={transects}
      onSelect={(target) => {
        if (target.kind === "drain") onTapDrain?.(target.id);
      }}
      onLoad={() => setReady(true)}
      onMoveEnd={(camera) => {
        remembered = { roundId, camera, nextDrainId: lastNext.current };
      }}
      location={location}
      controls={<LocationButton state={buttonState} onClick={onLocationTap} />}
    />
  );
}
