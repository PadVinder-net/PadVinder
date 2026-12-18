import {
  apiErrorCode,
  mayCreateTransect,
  useDrainMap,
  useMe,
  useOrganizations,
  useTransect,
  useTransectMap,
} from "@padvinder/api-client";
import type { MeResponse, Transect } from "@padvinder/contracts";
import {
  Button,
  MapSplitLayout,
  RouteStatusSummary,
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
import { PageBreadcrumb } from "./page-breadcrumb";
import {
  drainOrganizationsFor,
  useChosenOrganization,
  type DrainOrganization,
} from "./organization-chooser";
import { TransectEditor } from "./transect-editor";
import { TransectRounds } from "./transect-rounds";
import { TransectTabs, type TransectTab } from "./transect-tabs";

export type TransectPageMode = "view" | "edit" | "new";

/**
 * One transect: its name and a map, with the tabs Rondes (`/transects/{transectId}/rounds`, its
 * rounds) and Putten (`/transects/{transectId}/drains`, its drains in walking order); `tab` says
 * which is open. With `edit` (`/transects/{transectId}/edit`) the editor, for someone who may
 * change it. `new` (`/transects/new?organization=`) is the editor for a new transect.
 */
export function TransectPage({
  mode,
  tab = "rounds",
}: {
  mode: TransectPageMode;
  tab?: TransectTab;
}) {
  return mode === "new" ? <NewTransect /> : <ExistingTransect mode={mode} tab={tab} />;
}

function ExistingTransect({ mode, tab }: { mode: "view" | "edit"; tab: TransectTab }) {
  const { transectId = "" } = useParams();
  const transect = useTransect(transectId);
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
  if (mode === "edit") {
    if (!transect.data.mayEdit) return <NotFoundPage />;
    return (
      <TransectEditor
        key={transect.data.id}
        mode="edit"
        transect={transect.data}
        organizationId={transect.data.organizationId}
      />
    );
  }
  // A new page per transect, so nothing of one shows on another.
  return <TransectView key={transect.data.id} transect={transect.data} tab={tab} />;
}

/** The editor for a new transect in the organization of `?organization=`, for whoever may make one there. */
function NewTransect() {
  const me = useMe().data;
  if (!me) return null;
  return me.user.isPlatformAdmin ? (
    <NewTransectOfAll me={me} />
  ) : (
    <NewTransectIn me={me} organizations={drainOrganizationsFor(me, undefined)} />
  );
}

function NewTransectOfAll({ me }: { me: MeResponse }) {
  const organizations = useOrganizations();
  if (!organizations.data) {
    return (
      <main className="mx-auto max-w-7xl p-4">
        {organizations.error ? (
          <LoadError onRetry={() => void organizations.refetch()} />
        ) : (
          <p className="text-lg">Even geduld…</p>
        )}
      </main>
    );
  }
  return (
    <NewTransectIn
      me={me}
      organizations={drainOrganizationsFor(me, organizations.data.organizations)}
    />
  );
}

function NewTransectIn({
  me,
  organizations,
}: {
  me: MeResponse;
  organizations: DrainOrganization[];
}) {
  const { organizationId } = useChosenOrganization(organizations, "/transects");
  if (organizationId === null || !mayCreateTransect(me, organizationId)) return <NotFoundPage />;
  return <TransectEditor key={organizationId} mode="new" organizationId={organizationId} />;
}

function TransectView({ transect, tab }: { transect: Transect; tab: TransectTab }) {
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
      <PageBreadcrumb
        items={[
          { label: "Trajecten", to: `/transects?organization=${transect.organizationId}` },
          { label: transect.name },
        ]}
      />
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
          {transect.kind === "drain" ? (
            <div className="mt-2 text-lg">
              <RouteStatusSummary transect={transect} />
            </div>
          ) : null}
        </div>
        {transect.mayEdit ? (
          <Button asChild size="lg" variant="outline">
            <Link to={`/transects/${transect.id}/edit`}>Wijzig</Link>
          </Button>
        ) : null}
      </div>
      <MapSplitLayout
        table={
          <>
            <TransectTabs transectId={transect.id} />
            {tab === "rounds" ? (
              <TransectRounds transectId={transect.id} />
            ) : (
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
            )}
          </>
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
