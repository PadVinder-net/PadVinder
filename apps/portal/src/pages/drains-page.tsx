import {
  administersOrganization,
  apiErrorCode,
  useDownloadDrains,
  useDrain,
  useDrainChecks,
  useDrainMap,
  useDrains,
  useMe,
  useOrganizations,
  useTransectMap,
} from "@padvinder/api-client";
import { seasonOf, type DrainListFilter, type MeResponse } from "@padvinder/contracts";
import {
  apiErrorMessage,
  Button,
  DrainChecksPanel,
  DrainTable,
  drainCountText,
  FilterBadges,
  Input,
  Label,
  MapSplitLayout,
  showToast,
  transectLegendLabel,
} from "@padvinder/ui";
import {
  DrainPopup,
  MapView,
  mapBounds,
  type MapDrain,
  type MapInitialView,
  type MapLegendItem,
  type MapRef,
  type MapTransect,
  type MapTarget,
} from "@padvinder/ui/map";
import { useEffect, useRef, useState } from "react";
import { Link, useLocation, useNavigate, useParams, useSearchParams } from "react-router";
import { LoadError } from "./load-error";
import { NotFoundPage } from "./not-found-page";
import {
  drainOrganizationsFor,
  OrganizationChooser,
  useChosenOrganization,
  type DrainOrganization,
} from "./organization-chooser";

/** The Netherlands, for a map without any drain. */
const NETHERLANDS_VIEW: MapInitialView = { bounds: [3.2, 50.7, 7.3, 53.6] };
/** The drain's own spot is shown at least this close. */
const SELECTED_DRAIN_ZOOM = 17;

const legendTail: MapLegendItem[] = [
  { label: "niet in een traject", symbol: { kind: "drain", color: null } },
  { label: "ver van een straat", symbol: { kind: "drain", color: null, farFromStreet: true } },
];

const filterItems: { value: DrainListFilter; label: string }[] = [
  { value: "all", label: "Alles" },
  { value: "notInTransect", label: "Niet in een traject" },
  { value: "farFromStreet", label: "Ver van een straat" },
  { value: "due", label: "Aan de beurt" },
  { value: "failedThreeTimes", label: "3x niet gelukt" },
];

/**
 * The drains of an organization (`/drains`, and `/drains/{id}` with one selected): a table next
 * to a map, for platform admins, organization admins and coordinators. A platform admin may choose
 * among all organizations; the page follows the drain's own organization on a shared link.
 */
export function DrainsPage() {
  const me = useMe();
  if (!me.data) return null;
  return me.data.user.isPlatformAdmin ? (
    <AllOrganizations me={me.data} />
  ) : (
    <DrainsOfOrganizations me={me.data} organizations={drainOrganizationsFor(me.data, undefined)} />
  );
}

function AllOrganizations({ me }: { me: MeResponse }) {
  const organizations = useOrganizations();
  if (organizations.error) return <LoadError onRetry={() => void organizations.refetch()} />;
  if (!organizations.data) return <PageMessage>Putten laden…</PageMessage>;
  return (
    <DrainsOfOrganizations
      me={me}
      organizations={drainOrganizationsFor(me, organizations.data.organizations)}
    />
  );
}

function PageMessage({ children }: { children: string }) {
  return (
    <main className="mx-auto max-w-5xl p-4">
      <p className="text-lg">{children}</p>
    </main>
  );
}

function DrainsOfOrganizations({
  me,
  organizations,
}: {
  me: MeResponse;
  organizations: DrainOrganization[];
}) {
  const { drainId } = useParams();
  const location = useLocation();
  const [params, setParams] = useSearchParams();
  const chosen = useChosenOrganization(organizations);
  const drain = useDrain(drainId);
  const drainOrganizationId = drain.data?.organizationId ?? null;
  const organizationId = drainOrganizationId ?? chosen.organizationId;

  // A shared link names the drain's organization, whatever the address said.
  useEffect(() => {
    if (drainOrganizationId === null || params.get("organization") === drainOrganizationId) return;
    setParams(
      (current) => {
        const next = new URLSearchParams(current);
        next.set("organization", drainOrganizationId);
        return next;
      },
      { replace: true },
    );
  }, [drainOrganizationId, params, setParams]);

  if (organizationId === null) return <NotFoundPage />;
  const drainMissing = drainId !== undefined && apiErrorCode(drain.error) === "not_found";
  return (
    <main className="mx-auto max-w-7xl p-4">
      <div className="mb-4">
        <OrganizationChooser
          organizations={organizations}
          value={organizationId}
          onChange={chosen.choose}
        />
      </div>
      {drainMissing ? (
        <div className="mb-4 flex flex-wrap items-center gap-4 text-lg">
          <p role="status">Deze put bestaat niet.</p>
          <Link to={{ pathname: "/drains", search: location.search }} className="underline">
            Terug naar de putten
          </Link>
        </div>
      ) : null}
      <Drains
        key={organizationId}
        me={me}
        organizationId={organizationId}
        drainId={drainMissing ? undefined : drainId}
        drain={drain.data}
      />
    </main>
  );
}

function Drains({
  me,
  organizationId,
  drainId,
  drain,
}: {
  me: MeResponse;
  organizationId: string;
  drainId: string | undefined;
  drain: ReturnType<typeof useDrain>["data"];
}) {
  const navigate = useNavigate();
  const location = useLocation();
  const [params, setParams] = useSearchParams();
  const search = params.get("search") ?? "";
  const filterParam = params.get("filter");
  const filter: DrainListFilter =
    filterItems.find((item) => item.value === filterParam)?.value ?? "all";
  const list = useDrains(organizationId, { search, filter });
  const map = useDrainMap(organizationId, { search, filter });
  const transectMap = useTransectMap(organizationId, { status: "active" });
  const download = useDownloadDrains({
    onError: (error) => {
      // A missing confirmation opens the passkey modal and resends; no toast on top of it.
      const code = apiErrorCode(error);
      if (code !== "passkey_required") showToast(apiErrorMessage(code));
    },
  });
  const mayAdminister = me.user.isPlatformAdmin || administersOrganization(me, organizationId);

  // The search field is typed in at once and reaches the address after a pause.
  const [searchText, setSearchText] = useState(search);
  useEffect(() => {
    if (searchText.trim() === search) return;
    const timer = setTimeout(() => {
      setParams(
        (current) => {
          const next = new URLSearchParams(current);
          if (searchText.trim() === "") next.delete("search");
          else next.set("search", searchText.trim());
          return next;
        },
        { replace: true },
      );
    }, 300);
    return () => clearTimeout(timer);
  }, [searchText, search, setParams]);

  const setFilter = (value: DrainListFilter) =>
    setParams(
      (current) => {
        const next = new URLSearchParams(current);
        if (value === "all") next.delete("filter");
        else next.set("filter", value);
        return next;
      },
      { replace: true },
    );

  const [hovered, setHovered] = useState<MapTarget | null>(null);
  const select = (id: string) =>
    void navigate({ pathname: `/drains/${id}`, search: location.search });
  const closeDrain = () => void navigate({ pathname: "/drains", search: location.search });

  const mapDrains: MapDrain[] = (map.data?.drains ?? []).map((point) => ({
    id: point.id,
    position: { longitude: point.longitude, latitude: point.latitude },
    variant: "plain",
    color: point.transectColor,
    farFromStreet: point.farFromStreet,
  }));
  const activeTransects = transectMap.data?.transects ?? [];
  const mapTransects: MapTransect[] = activeTransects.map((transect) => ({
    id: transect.id,
    line: transect.line.coordinates,
    color: transect.color,
  }));
  const legend: MapLegendItem[] = [
    ...activeTransects.map((transect) => ({
      label: transectLegendLabel(transect.name, transect.lengthM),
      symbol: { kind: "line" as const, color: transect.color },
    })),
    ...legendTail,
  ];
  const mapReady = map.data !== undefined;
  const bounds = mapBounds({ drains: mapDrains, transects: mapTransects });
  const view: MapInitialView = bounds ? { bounds, padding: 48 } : NETHERLANDS_VIEW;

  const mapRef = useRef<MapRef>(null);
  const drainPosition = drain?.location;
  useEffect(() => {
    if (!mapReady || !drainPosition) return;
    const current = mapRef.current;
    if (!current) return;
    current.easeTo({
      center: [drainPosition.longitude, drainPosition.latitude],
      zoom: Math.max(current.getZoom(), SELECTED_DRAIN_ZOOM),
    });
  }, [mapReady, drain?.id, drainPosition?.longitude, drainPosition?.latitude]);

  // One toast per failed "Toon meer putten".
  const loadingMore = useRef(false);
  useEffect(() => {
    if (list.loadingMore) {
      loadingMore.current = true;
      return;
    }
    if (!loadingMore.current) return;
    loadingMore.current = false;
    if (list.loadMoreFailed) showToast(apiErrorMessage(null));
  }, [list.loadingMore, list.loadMoreFailed]);

  const selected: MapTarget | null = drainId ? { kind: "drain", id: drainId } : null;
  const rows = list.drains.map((item) => ({
    id: item.id,
    municipalId: item.municipalId,
    street: item.street,
    houseNumber: item.houseNumber,
    transectNames: item.transects.map((transect) => transect.name),
    checkStatus: item.checkStatus,
    seasonCheckCount: item.seasonCheckCount,
  }));

  return (
    <>
      <div className="mb-4 flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold">Putten</h1>
          {list.organizationCount !== undefined ? (
            <p className="text-muted-foreground">{drainCountText(list.organizationCount)}</p>
          ) : null}
        </div>
        {mayAdminister ? (
          <div className="flex flex-wrap gap-2">
            <Button
              size="lg"
              variant="outline"
              disabled={download.isPending}
              onClick={() => download.mutate(organizationId)}
            >
              Download putten
            </Button>
            <Button asChild size="lg">
              <Link to={`/drains/import?organization=${organizationId}`}>Importeer putten</Link>
            </Button>
          </div>
        ) : null}
      </div>
      {list.error && !mapReady ? (
        <LoadError onRetry={list.refetch} />
      ) : (
        <>
          <div className="mb-4 flex flex-col gap-4">
            <div className="flex max-w-md flex-col gap-2">
              <Label htmlFor="drains-search" className="text-base">
                Zoek op putnummer of straat
              </Label>
              <Input
                id="drains-search"
                type="search"
                className="h-11"
                placeholder="Zoek op putnummer of straat"
                value={searchText}
                onChange={(event) => setSearchText(event.target.value)}
              />
            </div>
            <FilterBadges label="Filter" items={filterItems} value={filter} onChange={setFilter} />
          </div>
          <MapSplitLayout
            table={
              <div className="flex flex-col items-start gap-4">
                {drain && drain.id === drainId ? (
                  <SelectedDrainChecks
                    drainId={drain.id}
                    municipalId={drain.municipalId}
                    onClose={closeDrain}
                  />
                ) : null}
                {list.error ? (
                  <LoadError onRetry={list.refetch} />
                ) : list.isPending ? (
                  <p className="text-lg">Putten laden…</p>
                ) : rows.length === 0 ? (
                  <p className="text-lg">
                    {list.organizationCount === 0
                      ? mayAdminister
                        ? "Nog geen putten. Importeer putten uit het bestand van de gemeente."
                        : "Nog geen putten."
                      : "Geen putten gevonden."}
                  </p>
                ) : (
                  <DrainTable
                    drains={rows}
                    hoveredId={hovered?.kind === "drain" ? hovered.id : null}
                    selectedId={drainId ?? null}
                    onHover={(id) => setHovered(id === null ? null : { kind: "drain", id })}
                    onSelect={select}
                  />
                )}
                {list.hasMore ? (
                  <Button size="lg" disabled={list.loadingMore} onClick={list.loadMore}>
                    {list.loadingMore ? "Even geduld…" : "Toon meer putten"}
                  </Button>
                ) : null}
              </div>
            }
            map={
              mapReady ? (
                <MapView
                  key={organizationId}
                  ref={mapRef}
                  ariaLabel="Kaart van de putten"
                  view={view}
                  drains={mapDrains}
                  transects={mapTransects}
                  legend={legend}
                  hovered={hovered}
                  selected={selected}
                  onHover={setHovered}
                  onSelect={(target) => {
                    if (target.kind === "drain") select(target.id);
                    if (target.kind === "transect") void navigate(`/transects/${target.id}`);
                  }}
                >
                  {drain && drain.id === drainId ? (
                    <DrainPopup
                      drain={{
                        municipalId: drain.municipalId,
                        street: drain.street,
                        houseNumber: drain.houseNumber,
                        type: drain.type,
                        transectNames: drain.transects.map((transect) => transect.name),
                        position: drain.location,
                        checkStatus: drain.checkStatus,
                      }}
                      onClose={closeDrain}
                    />
                  ) : null}
                </MapView>
              ) : (
                <p className="text-lg">Kaart laden…</p>
              )
            }
          />
        </>
      )}
    </>
  );
}

function SelectedDrainChecks({
  drainId,
  municipalId,
  onClose,
}: {
  drainId: string;
  municipalId: string;
  onClose: () => void;
}) {
  const checks = useDrainChecks(drainId, seasonOf(new Date()));
  return (
    <DrainChecksPanel
      municipalId={municipalId}
      checks={checks.isPending ? undefined : checks.checks}
      error={checks.error}
      onRetry={checks.refetch}
      onClose={onClose}
    />
  );
}
