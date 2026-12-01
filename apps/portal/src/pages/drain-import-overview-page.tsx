import {
  apiErrorCode,
  useApplyDrainImport,
  useDiscardDrainImport,
  useDrainImport,
  useDrainImportMap,
  useDrainImportRows,
  useRetryDrainImport,
} from "@padvinder/api-client";
import {
  drainImportRowFilterSchema,
  type DrainImport,
  type DrainImportRowFilter,
} from "@padvinder/contracts";
import {
  apiErrorMessage,
  Button,
  ConfirmDialog,
  DrainImportChangeTable,
  DrainImportProgress,
  drainCountText,
  FilterBadges,
  importConfirmText,
  MapSplitLayout,
  showToast,
} from "@padvinder/ui";
import {
  MAP_COLORS,
  MapView,
  mapBounds,
  type MapImportChange,
  type MapInitialView,
  type MapLegendItem,
  type MapTarget,
} from "@padvinder/ui/map";
import { useEffect, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router";
import { LoadError } from "./load-error";
import { NotFoundPage } from "./not-found-page";

const legend: MapLegendItem[] = [
  { label: "nieuw", symbol: { kind: "drain", color: MAP_COLORS.importNew } },
  { label: "gewijzigd", symbol: { kind: "drain", color: MAP_COLORS.importChanged } },
  { label: "ongewijzigd", symbol: { kind: "drain", color: MAP_COLORS.importUnchanged } },
  { label: "oude plek", symbol: { kind: "dashedRing", color: MAP_COLORS.importChanged } },
  {
    label: "niet meer in het bestand",
    symbol: { kind: "dashedRing", color: MAP_COLORS.importMissing },
  },
];

const outdatedText =
  "Er is intussen een andere import doorgevoerd. Het overzicht wordt opnieuw gemaakt.";

/**
 * An import by its state (`/drains/imports/{id}`, the link in the mail): waiting for the
 * overview (step 2), the overview with its changes (step 3, and the question of step 4), or the
 * result. The page shows what the server says now, so a link opened later never shows a stale step.
 */
export function DrainImportOverviewPage() {
  const { drainImportId } = useParams();
  const navigate = useNavigate();
  const drainImport = useDrainImport(drainImportId);
  const [outdated, setOutdated] = useState(false);
  const [confirming, setConfirming] = useState(false);

  // The apply mutation lives here, not in step 3: it outlives the dialog (a passkey confirmation
  // sends it again) and step 3 goes away when the import is outdated.
  const apply = useApplyDrainImport({});
  const discard = useDiscardDrainImport({
    onDiscarded: (discarded) => {
      showToast("De import is geannuleerd.");
      void navigate(`/drains?organization=${discarded.organizationId}`);
    },
  });
  const retry = useRetryDrainImport();

  const applyCode = apiErrorCode(apply.error);
  const refetch = drainImport.refetch;
  useEffect(() => {
    if (applyCode === "import_outdated") {
      setConfirming(false);
      setOutdated(true);
    }
    if (
      applyCode === "import_outdated" ||
      applyCode === "import_closed" ||
      applyCode === "import_not_ready"
    )
      void refetch();
  }, [applyCode, refetch]);

  const code = apiErrorCode(drainImport.error);
  if (!drainImportId || code === "not_found" || code === "not_allowed") return <NotFoundPage />;
  if (drainImport.error && !drainImport.data)
    return (
      <Shell>
        <LoadError onRetry={() => void drainImport.refetch()} />
      </Shell>
    );
  const current = drainImport.data;
  if (!current)
    return (
      <Shell>
        <p className="text-lg">Laden…</p>
      </Shell>
    );

  const drainsAddress = `/drains?organization=${current.organizationId}`;
  const importAddress = `/drains/import?organization=${current.organizationId}`;

  if (current.status === "applied")
    return (
      <Shell>
        <p className="mb-4 text-lg">De putten zijn geïmporteerd.</p>
        <Button asChild size="lg">
          <Link to={drainsAddress}>Bekijk de putten</Link>
        </Button>
      </Shell>
    );
  if (current.status === "discarded" || current.status === "expired")
    return (
      <Shell>
        <p className="mb-4 text-lg">
          {current.status === "discarded"
            ? "De import is geannuleerd."
            : "Dit overzicht is verlopen. Importeer het bestand opnieuw."}
        </p>
        <Button asChild size="lg">
          <Link to={importAddress}>Importeer putten</Link>
        </Button>
      </Shell>
    );

  const cancel = (
    <Button
      size="lg"
      variant="outline"
      disabled={discard.isPending}
      onClick={() => discard.mutate(current.id)}
    >
      Annuleer import
    </Button>
  );
  const discardError = discard.error ? (
    <p role="alert" className="mt-2 text-base text-destructive">
      {apiErrorMessage(apiErrorCode(discard.error))}
    </p>
  ) : null;

  if (current.status === "preparing" || current.status === "failed") {
    const failed = current.status === "failed";
    return (
      <Shell subtitle={`${current.fileName} · ${drainCountText(current.rowCount)}`}>
        {outdated && !failed ? <p className="mb-4 text-lg">{outdatedText}</p> : null}
        <DrainImportProgress stage={current.stage} failed={failed} />
        {failed ? (
          <div className="mt-4 flex flex-col items-start gap-4">
            <p role="alert" className="text-lg">
              Het ophalen van de straten is niet gelukt.
            </p>
            {retry.error ? (
              <p role="alert" className="text-base text-destructive">
                {apiErrorMessage(apiErrorCode(retry.error))}
              </p>
            ) : null}
            <div className="flex flex-wrap gap-2">
              <Button
                size="lg"
                disabled={retry.isPending}
                onClick={() => {
                  setOutdated(false);
                  retry.mutate(current.id);
                }}
              >
                Probeer opnieuw
              </Button>
              {cancel}
            </div>
            {discardError}
          </div>
        ) : (
          <p className="mt-4 text-lg">
            Dit duurt meestal minder dan een minuut. Je krijgt een mail als het klaar is, dus je
            kunt deze pagina sluiten.
          </p>
        )}
      </Shell>
    );
  }

  return (
    <Shell
      subtitle={`${current.fileName} · ${drainCountText(current.rowCount)} · controleer wat er verandert`}
      wide
    >
      <Overview drainImport={current} />
      <div className="mt-4 flex flex-wrap items-center gap-2">
        {cancel}
        <Button
          size="lg"
          onClick={() => {
            apply.reset();
            setConfirming(true);
          }}
        >
          Importeer
        </Button>
      </div>
      {discardError}
      <ConfirmDialog
        open={confirming}
        title="Putten importeren?"
        text={`${importConfirmText(current.counts ?? { new: 0, changed: 0 })} Dit kun je niet ongedaan maken.`}
        confirmLabel="Importeer"
        cancelLabel="Terug"
        pending={apply.isPending}
        error={
          apply.error && applyCode !== "passkey_required" ? apiErrorMessage(applyCode) : undefined
        }
        onConfirm={() => apply.mutate(current.id)}
        onCancel={() => setConfirming(false)}
      />
    </Shell>
  );
}

function Shell({
  subtitle,
  wide,
  children,
}: {
  subtitle?: string;
  wide?: boolean;
  children: React.ReactNode;
}) {
  return (
    <main className={wide ? "mx-auto max-w-7xl p-4" : "mx-auto max-w-3xl p-4"}>
      <div className="mb-4">
        <h1 className="text-2xl font-bold">Putten importeren</h1>
        {subtitle ? <p className="text-muted-foreground">{subtitle}</p> : null}
      </div>
      {children}
    </main>
  );
}

/** Step 3: the filter badges, the changes as a table and on the map. */
function Overview({ drainImport }: { drainImport: DrainImport }) {
  const [params, setParams] = useSearchParams();
  const parsed = drainImportRowFilterSchema.safeParse(params.get("filter"));
  const filter: DrainImportRowFilter = parsed.success ? parsed.data : "all";
  const rows = useDrainImportRows(drainImport.id, filter, { enabled: true });
  const map = useDrainImportMap(drainImport.id, filter, { enabled: true });
  const [hovered, setHovered] = useState<MapTarget | null>(null);
  const counts = drainImport.counts;

  const setFilter = (value: DrainImportRowFilter) =>
    setParams(
      (current) => {
        const next = new URLSearchParams(current);
        if (value === "all") next.delete("filter");
        else next.set("filter", value);
        return next;
      },
      { replace: true },
    );

  const items: { value: DrainImportRowFilter; label: string; count: number }[] = [
    { value: "all", label: `Alles (${counts?.all ?? 0})`, count: counts?.all ?? 0 },
    { value: "new", label: `${counts?.new ?? 0} nieuw`, count: counts?.new ?? 0 },
    { value: "changed", label: `${counts?.changed ?? 0} gewijzigd`, count: counts?.changed ?? 0 },
    {
      value: "unchanged",
      label: `${counts?.unchanged ?? 0} ongewijzigd`,
      count: counts?.unchanged ?? 0,
    },
    {
      value: "missing",
      label: `${counts?.missing ?? 0} niet meer in het bestand, blijven staan`,
      count: counts?.missing ?? 0,
    },
    {
      value: "farFromStreet",
      label: `${counts?.farFromStreet ?? 0} ver van een straat`,
      count: counts?.farFromStreet ?? 0,
    },
  ];
  const shown = items.filter(
    (item) => item.value === "all" || item.count > 0 || item.value === filter,
  );

  // One toast per failed "Toon meer putten".
  const [wasLoadingMore, setWasLoadingMore] = useState(false);
  useEffect(() => {
    if (rows.loadingMore) {
      setWasLoadingMore(true);
      return;
    }
    if (!wasLoadingMore) return;
    setWasLoadingMore(false);
    if (rows.loadMoreFailed) showToast(apiErrorMessage(null));
  }, [rows.loadingMore, rows.loadMoreFailed, wasLoadingMore]);

  const changes: MapImportChange[] = (map.data?.changes ?? []).map((change) => ({
    id: change.id,
    position: { longitude: change.longitude, latitude: change.latitude },
    change: change.change,
    previousPosition: change.previous
      ? { longitude: change.previous.longitude, latitude: change.previous.latitude }
      : undefined,
  }));

  return (
    <>
      <div className="mb-4">
        <FilterBadges
          label="Filter"
          items={shown.map(({ value, label }) => ({ value, label }))}
          value={filter}
          onChange={setFilter}
        />
      </div>
      <MapSplitLayout
        table={
          <div className="flex flex-col items-start gap-4">
            {rows.error ? (
              <LoadError onRetry={rows.refetch} />
            ) : rows.isPending ? (
              <p className="text-lg">Overzicht laden…</p>
            ) : rows.rows.length === 0 ? (
              <p className="text-lg">Geen putten gevonden.</p>
            ) : (
              <DrainImportChangeTable
                rows={rows.rows}
                hoveredId={hovered?.kind === "importChange" ? hovered.id : null}
                onHover={(id) => setHovered(id === null ? null : { kind: "importChange", id })}
              />
            )}
            {rows.hasMore ? (
              <Button size="lg" disabled={rows.loadingMore} onClick={rows.loadMore}>
                {rows.loadingMore ? "Even geduld…" : "Toon meer putten"}
              </Button>
            ) : null}
          </div>
        }
        map={
          map.data ? (
            <ImportMap changes={changes} hovered={hovered} onHover={setHovered} />
          ) : map.error ? (
            <LoadError onRetry={() => void map.refetch()} />
          ) : (
            <p className="text-lg">Kaart laden…</p>
          )
        }
      />
    </>
  );
}

/** The map, mounted once: its view is that of the first answer, a new filter only changes the points. */
function ImportMap({
  changes,
  hovered,
  onHover,
}: {
  changes: MapImportChange[];
  hovered: MapTarget | null;
  onHover(target: MapTarget | null): void;
}) {
  const [view] = useState<MapInitialView>(() => {
    const bounds = mapBounds({ importChanges: changes });
    return bounds ? { bounds, padding: 48 } : { bounds: [3.2, 50.7, 7.3, 53.6] };
  });
  return (
    <MapView
      ariaLabel="Kaart van de import"
      view={view}
      importChanges={changes}
      legend={legend}
      hovered={hovered}
      onHover={onHover}
    />
  );
}
