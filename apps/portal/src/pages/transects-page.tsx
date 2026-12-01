import {
  mayCreateTransect,
  useDrainMap,
  useMe,
  useOrganizations,
  useTransectMap,
  useTransects,
} from "@padvinder/api-client";
import type { MeResponse } from "@padvinder/contracts";
import {
  apiErrorMessage,
  Button,
  Input,
  Label,
  MapSplitLayout,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  showToast,
  TransectTable,
} from "@padvinder/ui";
import {
  MapView,
  mapBounds,
  type MapDrain,
  type MapInitialView,
  type MapTarget,
  type MapTransect,
} from "@padvinder/ui/map";
import { useEffect, useRef, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router";
import { LoadError } from "./load-error";
import { NotFoundPage } from "./not-found-page";
import {
  drainOrganizationsFor,
  OrganizationChooser,
  useChosenOrganization,
  type DrainOrganization,
} from "./organization-chooser";

/** The Netherlands, for a map without any drain or transect. */
const NETHERLANDS_VIEW: MapInitialView = { bounds: [3.2, 50.7, 7.3, 53.6] };
const ALL_GROUPS = "all";

/**
 * The transects of an organization (`/transects`): a table next to a map, for platform admins,
 * organization admins and coordinators. Search, working group and organization live in the address.
 */
export function TransectsPage() {
  const me = useMe();
  if (!me.data) return null;
  return me.data.user.isPlatformAdmin ? (
    <AllOrganizations me={me.data} />
  ) : (
    <TransectsOfOrganizations
      me={me.data}
      organizations={drainOrganizationsFor(me.data, undefined)}
    />
  );
}

function AllOrganizations({ me }: { me: MeResponse }) {
  const organizations = useOrganizations();
  if (organizations.error) return <LoadError onRetry={() => void organizations.refetch()} />;
  if (!organizations.data) {
    return (
      <main className="mx-auto max-w-5xl p-4">
        <p className="text-lg">Trajecten laden…</p>
      </main>
    );
  }
  return (
    <TransectsOfOrganizations
      me={me}
      organizations={drainOrganizationsFor(me, organizations.data.organizations)}
    />
  );
}

function TransectsOfOrganizations({
  me,
  organizations,
}: {
  me: MeResponse;
  organizations: DrainOrganization[];
}) {
  const chosen = useChosenOrganization(organizations, "/transects");
  if (chosen.organizationId === null) return <NotFoundPage />;
  return (
    <main className="mx-auto max-w-7xl p-4">
      <div className="mb-4">
        <OrganizationChooser
          organizations={organizations}
          value={chosen.organizationId}
          onChange={chosen.choose}
        />
      </div>
      <Transects key={chosen.organizationId} me={me} organizationId={chosen.organizationId} />
    </main>
  );
}

function Transects({ me, organizationId }: { me: MeResponse; organizationId: string }) {
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const search = params.get("search") ?? "";
  const workingGroupId = params.get("workingGroup") ?? undefined;
  const filters = { search, workingGroupId };
  const list = useTransects(organizationId, filters);
  const transectMap = useTransectMap(organizationId, filters);
  const everyTransect = useTransectMap(organizationId, {});
  const drainMap = useDrainMap(organizationId, { filter: "all" });

  const workingGroups = [
    ...new Map(
      (everyTransect.data?.transects ?? []).map((transect) => [
        transect.workingGroup.id,
        transect.workingGroup,
      ]),
    ).values(),
  ].sort((a, b) => a.name.localeCompare(b.name, "nl"));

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

  const setWorkingGroup = (value: string) =>
    setParams(
      (current) => {
        const next = new URLSearchParams(current);
        if (value === ALL_GROUPS) next.delete("workingGroup");
        else next.set("workingGroup", value);
        return next;
      },
      { replace: true },
    );

  const [hovered, setHovered] = useState<MapTarget | null>(null);
  const open = (id: string) => void navigate(`/transects/${id}`);

  const mapDrains: MapDrain[] = (drainMap.data?.drains ?? []).map((point) => ({
    id: point.id,
    position: { longitude: point.longitude, latitude: point.latitude },
    variant: "muted",
  }));
  const mapTransects: MapTransect[] = (transectMap.data?.transects ?? []).map((transect) => ({
    id: transect.id,
    line: transect.line.coordinates,
    color: transect.color,
    muted: !transect.active,
  }));
  const mapReady =
    transectMap.data !== undefined && (drainMap.data !== undefined || !!drainMap.error);
  const bounds = mapBounds({ drains: mapDrains, transects: mapTransects });
  const view: MapInitialView = bounds ? { bounds, padding: 48 } : NETHERLANDS_VIEW;

  // One toast per failed "Toon meer trajecten".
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

  const filtered = search !== "" || workingGroupId !== undefined;
  const mayCreate = mayCreateTransect(me, organizationId);

  return (
    <>
      <div className="mb-4 flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold">Trajecten</h1>
          {list.matchingCount !== undefined ? (
            <p className="text-muted-foreground">{countText(list.matchingCount)}</p>
          ) : null}
        </div>
        {mayCreate ? (
          <Button asChild size="lg">
            <Link to={`/transects/new?organization=${organizationId}`}>Nieuw traject</Link>
          </Button>
        ) : null}
      </div>
      {list.error && !mapReady ? (
        <LoadError onRetry={list.refetch} />
      ) : (
        <>
          <div className="mb-4 flex flex-wrap gap-4">
            <div className="flex w-full max-w-md flex-col gap-2">
              <Label htmlFor="transects-search" className="text-base">
                Zoek op naam
              </Label>
              <Input
                id="transects-search"
                type="search"
                className="h-11"
                placeholder="Zoek op naam"
                value={searchText}
                onChange={(event) => setSearchText(event.target.value)}
              />
            </div>
            <div className="flex w-80 flex-col gap-2">
              <Label htmlFor="transects-working-group" className="text-base">
                Werkgroep
              </Label>
              <Select value={workingGroupId ?? ALL_GROUPS} onValueChange={setWorkingGroup}>
                <SelectTrigger id="transects-working-group" className="h-11">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={ALL_GROUPS}>Alle werkgroepen</SelectItem>
                  {workingGroups.map((group) => (
                    <SelectItem key={group.id} value={group.id}>
                      {group.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>
          <MapSplitLayout
            table={
              <div className="flex flex-col items-start gap-4">
                {list.error ? (
                  <LoadError onRetry={list.refetch} />
                ) : list.isPending ? (
                  <p className="text-lg">Trajecten laden…</p>
                ) : list.transects.length === 0 ? (
                  <p className="text-lg">
                    {filtered ? "Geen trajecten gevonden." : "Nog geen trajecten."}
                  </p>
                ) : (
                  <TransectTable
                    transects={list.transects}
                    hoveredId={hovered?.kind === "transect" ? hovered.id : null}
                    onHover={(id) => setHovered(id === null ? null : { kind: "transect", id })}
                    onOpen={open}
                  />
                )}
                {list.hasMore ? (
                  <Button size="lg" disabled={list.loadingMore} onClick={list.loadMore}>
                    {list.loadingMore ? "Even geduld…" : "Toon meer trajecten"}
                  </Button>
                ) : null}
              </div>
            }
            map={
              mapReady ? (
                <MapView
                  ariaLabel="Kaart van de trajecten"
                  view={view}
                  drains={mapDrains}
                  transects={mapTransects}
                  hovered={hovered}
                  onHover={setHovered}
                  onSelect={(target) => {
                    if (target.kind === "transect") open(target.id);
                  }}
                />
              ) : transectMap.error ? (
                <LoadError onRetry={() => void transectMap.refetch()} />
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

function countText(n: number): string {
  return n === 1 ? "1 traject" : `${n} trajecten`;
}
