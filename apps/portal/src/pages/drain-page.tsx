import {
  apiErrorCode,
  useDrain,
  useDrainChecks,
  useDrainMap,
  useTransectMap,
} from "@padvinder/api-client";
import { FIRST_SEASON, seasonOf, type Drain } from "@padvinder/contracts";
import {
  apiErrorMessage,
  Button,
  DrainChecksTable,
  DrainDetails,
  Label,
  MapSplitLayout,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  showToast,
  streetText,
} from "@padvinder/ui";
import { MapView } from "@padvinder/ui/map";
import { useEffect, useRef } from "react";
import { useNavigate, useParams, useSearchParams } from "react-router";
import { drainMapLayers } from "./drain-map-layers";
import { LoadError } from "./load-error";
import { NotFoundPage } from "./not-found-page";
import { PageBreadcrumb } from "./page-breadcrumb";

/** The drain's own spot, close enough to tell it from its neighbours. */
const DRAIN_ZOOM = 17;

/** The seasons to choose from: this one down to the first PadVinder records. */
function seasonsUpTo(current: number): number[] {
  const seasons: number[] = [];
  for (let season = current; season >= Math.min(FIRST_SEASON, current); season--) {
    seasons.push(season);
  }
  return seasons;
}

/**
 * One drain (`/drains/{drainId}`): its details beside a map, and under them its checks of a season
 * (`?season=`, this season by default). A drain the person may not see gives the not-found page.
 */
export function DrainPage() {
  const { drainId = "" } = useParams();
  const drain = useDrain(drainId);
  if (drain.isPending) {
    return (
      <main className="mx-auto max-w-7xl p-4">
        <p className="text-lg">Put laden…</p>
      </main>
    );
  }
  if (!drain.data) {
    const code = apiErrorCode(drain.error);
    if (code === "not_found" || code === "not_allowed") return <NotFoundPage />;
    return (
      <main className="mx-auto max-w-7xl p-4">
        <LoadError onRetry={() => void drain.refetch()} />
      </main>
    );
  }
  // A new page per drain, so nothing of one shows on another.
  return <DrainView key={drain.data.id} drain={drain.data} />;
}

function DrainView({ drain }: { drain: Drain }) {
  const navigate = useNavigate();
  const drainMap = useDrainMap(drain.organizationId, { filter: "all" });
  const transectMap = useTransectMap(drain.organizationId, { status: "active" });
  const ownTransectIds = new Set(drain.transects.map((transect) => transect.id));
  const layers = drainMapLayers(
    drainMap.data?.drains ?? [],
    (transectMap.data?.transects ?? []).filter((transect) => ownTransectIds.has(transect.id)),
  );

  return (
    <main className="mx-auto max-w-7xl p-4">
      <PageBreadcrumb
        items={[
          { label: "Putten", to: `/drains?organization=${drain.organizationId}` },
          { label: drain.municipalId },
        ]}
      />
      <div className="mb-6 flex flex-wrap items-baseline gap-x-4">
        <h1 className="text-2xl font-bold">Put {drain.municipalId}</h1>
        <p className="text-lg">{streetText(drain.street, drain.houseNumber)}</p>
      </div>
      <MapSplitLayout
        table={
          <DrainDetails
            className="text-lg"
            drain={{
              type: drain.type,
              transectNames: drain.transects.map((transect) => transect.name),
              checkStatus: drain.checkStatus,
              seasonCheckCount: drain.seasonCheckCount,
              farFromStreet: drain.farFromStreet,
            }}
          />
        }
        map={
          <MapView
            ariaLabel="Kaart van de put"
            view={{ center: drain.location, zoom: DRAIN_ZOOM }}
            drains={layers.drains}
            transects={layers.transects}
            legend={layers.legend}
            selected={{ kind: "drain", id: drain.id }}
            onSelect={(target) => {
              if (target.kind === "drain" && target.id !== drain.id) {
                void navigate(`/drains/${target.id}`);
              }
              if (target.kind === "transect") void navigate(`/transects/${target.id}`);
            }}
          />
        }
      />
      <DrainChecks drainId={drain.id} />
    </main>
  );
}

function DrainChecks({ drainId }: { drainId: string }) {
  const [params, setParams] = useSearchParams();
  const current = seasonOf(new Date());
  const seasons = seasonsUpTo(current);
  const asked = Number(params.get("season"));
  const season = seasons.includes(asked) ? asked : current;
  const checks = useDrainChecks(drainId, season);

  const chooseSeason = (value: string) =>
    setParams(
      (existing) => {
        const next = new URLSearchParams(existing);
        if (Number(value) === current) next.delete("season");
        else next.set("season", value);
        return next;
      },
      { replace: true },
    );

  // One toast per failed "Toon meer controles".
  const loadingMore = useRef(false);
  useEffect(() => {
    if (checks.loadingMore) {
      loadingMore.current = true;
      return;
    }
    if (!loadingMore.current) return;
    loadingMore.current = false;
    if (checks.loadMoreFailed) showToast(apiErrorMessage(null));
  }, [checks.loadingMore, checks.loadMoreFailed]);

  const code = apiErrorCode(checks.error);
  return (
    <section aria-labelledby="drain-checks-heading" className="mt-8 flex flex-col gap-4">
      <h2 id="drain-checks-heading" className="text-xl font-bold">
        Controles
      </h2>
      <div className="flex w-40 flex-col gap-2">
        <Label htmlFor="drain-checks-season" className="text-base">
          Seizoen
        </Label>
        <Select value={String(season)} onValueChange={chooseSeason}>
          <SelectTrigger id="drain-checks-season" className="h-11">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {seasons.map((option) => (
              <SelectItem key={option} value={String(option)}>
                {option}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      {checks.error ? (
        code === "not_allowed" || code === "not_found" ? (
          <p role="alert" className="text-lg">
            {apiErrorMessage(code)}
          </p>
        ) : (
          <LoadError onRetry={checks.refetch} />
        )
      ) : checks.isPending ? (
        <p className="text-lg">Controles laden…</p>
      ) : (
        <div className="flex flex-col items-start gap-4">
          <DrainChecksTable checks={checks.checks} season={season} />
          {checks.hasMore ? (
            <Button size="lg" disabled={checks.loadingMore} onClick={checks.loadMore}>
              {checks.loadingMore ? "Even geduld…" : "Toon meer controles"}
            </Button>
          ) : null}
        </div>
      )}
    </section>
  );
}
