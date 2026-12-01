import { apiErrorCode, useDrainMap, useTransect, useTransectMap } from "@padvinder/api-client";
import type { Transect } from "@padvinder/contracts";
import {
  Button,
  MapSplitLayout,
  TransectDrainList,
  transectLegendLabel,
  transectSubtitle,
} from "@padvinder/ui";
import {
  MAP_COLORS,
  MapView,
  mapBounds,
  type MapDrain,
  type MapInitialView,
  type MapLegendItem,
  type MapTransect,
} from "@padvinder/ui/map";
import { Link, useParams } from "react-router";
import { LoadError } from "./load-error";
import { NotFoundPage } from "./not-found-page";

export type TransectPageMode = "view" | "edit" | "new";

/**
 * One transect (`/transects/{transectId}`): its name, its drains in walking order and a map.
 * Only the view is built here; the editor follows.
 */
export function TransectPage({ mode }: { mode: TransectPageMode }) {
  const { transectId = "" } = useParams();
  const transect = useTransect(transectId);
  if (mode !== "view") return <NotFoundPage />;
  if (transect.isPending)
    return (
      <main className="mx-auto max-w-7xl p-4">
        <p className="text-lg">Traject laden…</p>
      </main>
    );
  if (!transect.data) {
    const code = apiErrorCode(transect.error);
    if (code === "not_found" || code === "not_allowed") return <NotFoundPage />;
    return (
      <main className="mx-auto max-w-7xl p-4">
        <LoadError onRetry={() => void transect.refetch()} />
      </main>
    );
  }
  // A new page per transect, so nothing of one shows on another.
  return <TransectView key={transect.data.id} transect={transect.data} />;
}

function TransectView({ transect }: { transect: Transect }) {
  const transects = useTransectMap(transect.organizationId, {});
  const drainMap = useDrainMap(transect.organizationId, { filter: "all" });

  const onTransect = transect.drains
    .filter((drain) => drain.position !== null)
    .sort((a, b) => a.position! - b.position!);
  const onIds = new Set(onTransect.map((drain) => drain.id));
  const alongIds = new Set(transect.alongDrains.map((drain) => drain.id));

  const drains: MapDrain[] = [
    ...(drainMap.data?.drains ?? [])
      .filter((point) => !onIds.has(point.id) && !alongIds.has(point.id))
      .map((point): MapDrain => ({
        id: point.id,
        position: { longitude: point.longitude, latitude: point.latitude },
        variant: "muted",
      })),
    ...transect.alongDrains.map((drain): MapDrain => ({
      id: drain.id,
      position: { longitude: drain.longitude, latitude: drain.latitude },
      variant: "along",
    })),
    ...onTransect.map((drain): MapDrain => ({
      id: drain.id,
      position: { longitude: drain.longitude, latitude: drain.latitude },
      variant: "numbered",
      color: transect.color,
      number: drain.position!,
    })),
  ];
  const mapTransects: MapTransect[] = [
    ...(transects.data?.transects ?? [])
      .filter((other) => other.id !== transect.id)
      .map((other) => ({
        id: other.id,
        line: other.line.coordinates,
        color: other.color,
        muted: true,
      })),
    { id: transect.id, line: transect.line.coordinates, color: transect.color },
  ];
  const legend: MapLegendItem[] = [
    {
      label: transectLegendLabel(transect.name, transect.lengthM),
      symbol: { kind: "line", color: transect.color },
    },
    {
      label: "langs het traject, niet erop",
      symbol: { kind: "dashedRing", color: MAP_COLORS.noTransectRing },
    },
  ];
  const own = mapTransects.filter((candidate) => candidate.id === transect.id);
  const bounds = mapBounds({
    drains: drains.filter((drain) => drain.variant !== "muted"),
    transects: own,
  });
  const view: MapInitialView = bounds
    ? { bounds, padding: 48 }
    : { bounds: [3.2, 50.7, 7.3, 53.6] };

  return (
    <main className="mx-auto max-w-7xl p-4">
      <div className="mb-6 flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold">{transect.name}</h1>
          <p className="text-lg text-muted-foreground">
            {transectSubtitle({
              kind: transect.kind,
              workingGroupName: transect.workingGroup.name,
              drainCount: onTransect.length,
              lengthM: transect.lengthM,
              active: transect.active,
            })}
          </p>
        </div>
        {transect.mayEdit ? (
          <Button asChild size="lg" variant="outline">
            <Link to={`/transects/${transect.id}/edit`}>Wijzig</Link>
          </Button>
        ) : null}
      </div>
      <MapSplitLayout
        table={
          <TransectDrainList
            heading={`Putten op dit traject (${onTransect.length}), in loopvolgorde`}
            mode="view"
            drains={onTransect.map((drain) => ({
              id: drain.id,
              municipalId: drain.municipalId,
              street: drain.street,
              houseNumber: drain.houseNumber,
              position: { longitude: drain.longitude, latitude: drain.latitude },
              alongLine: drain.alongLine,
            }))}
          />
        }
        map={
          <MapView
            ariaLabel="Kaart van het traject"
            view={view}
            drains={drains}
            transects={mapTransects}
            legend={legend}
          />
        }
      />
    </main>
  );
}
