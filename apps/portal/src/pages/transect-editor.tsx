import {
  apiErrorCode,
  isPasskeyRequired,
  usePasskeyConfirmation,
  useCreateTransect,
  useDrainMap,
  useManagedWorkingGroups,
  useMe,
  useStreetNetwork,
  useTransect,
  useTransectMap,
  useUpdateTransect,
} from "@padvinder/api-client";
import type { ManagedWorkingGroup, MeResponse, Transect } from "@padvinder/contracts";
import {
  apiErrorMessage,
  Button,
  ConfirmDialog,
  Label,
  MapSplitLayout,
  RouteEditorBox,
  showToast,
  Switch,
  TransectDrainList,
  TransectFields,
  transectCountsText,
  transectNameTakenMessage,
  transectSubtitleParts,
  transectTooLongMessage,
  transectTooManyBendsMessage,
  transectTooManyPointsMessage,
  type LineDrain,
} from "@padvinder/ui";
import {
  MAP_COLORS,
  MapView,
  mapBounds,
  type MapDrain,
  type MapInitialView,
  type MapTransect,
  type RouteEditor,
} from "@padvinder/ui/map";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { useBlocker, useNavigate } from "react-router";
import { LoadError } from "./load-error";
import { PageBreadcrumb } from "./page-breadcrumb";
import {
  transectGroupChoices,
  useTransectDraft,
  type WorkingGroupChoice,
} from "./use-transect-draft";

/** The Netherlands, for an organization without any drain. */
const NETHERLANDS_VIEW: MapInitialView = { bounds: [3.2, 50.7, 7.3, 53.6] };

const limitMessages: Record<NonNullable<RouteEditor["limit"]>, string> = {
  waypoints: transectTooManyPointsMessage,
  length: transectTooLongMessage,
  coordinates: transectTooManyBendsMessage,
};

export type TransectEditorProps =
  | { mode: "new"; transect?: undefined; organizationId: string }
  | { mode: "edit"; transect: Transect; organizationId: string };

/**
 * Making (`/transects/new`) or changing (`/transects/{id}/edit`) a transect: the fields and the
 * drains on the left, the map to draw on at the right. Waits for what the draft is made from
 * (the drains, and the working groups for an admin), then starts the draft once.
 */
export function TransectEditor(props: TransectEditorProps) {
  const me = useMe().data;
  if (!me) return null;
  const isAdmin =
    me.user.isPlatformAdmin ||
    me.organizationAdminOf.some((organization) => organization.id === props.organizationId);
  // Only an admin chooses from the managed groups; for anyone else that list could ask for a
  // passkey confirmation that this page does not need.
  return isAdmin ? (
    <WithManagedGroups {...props} me={me} />
  ) : (
    <EditorLoader {...props} me={me} managed={[]} />
  );
}

function WithManagedGroups(props: TransectEditorProps & { me: MeResponse }) {
  const managed = useManagedWorkingGroups();
  if (!managed.data)
    return <Waiting onRetry={managed.error ? () => void managed.refetch() : null} />;
  return <EditorLoader {...props} managed={managed.data.workingGroups} />;
}

function Waiting({ onRetry }: { onRetry: (() => void) | null }) {
  return (
    <main className="mx-auto max-w-7xl p-4">
      {onRetry ? <LoadError onRetry={onRetry} /> : <p className="text-lg">Even geduld…</p>}
    </main>
  );
}

function EditorLoader({
  mode,
  transect,
  organizationId,
  me,
  managed,
}: TransectEditorProps & { me: MeResponse; managed: readonly ManagedWorkingGroup[] }) {
  const drainMap = useDrainMap(organizationId, { filter: "all" });
  const latest = useTransect(transect?.id);
  // A new draft after "Laad opnieuw", from the transect as it is now.
  const [generation, setGeneration] = useState(0);

  const points = drainMap.data?.drains;
  // Stable between renders, so the draft's lists and the map's source are not made again.
  const drains = useMemo<LineDrain[]>(
    () =>
      (points ?? []).map((point) => ({
        id: point.id,
        municipalId: point.municipalId,
        street: point.street,
        houseNumber: point.houseNumber,
        position: { longitude: point.longitude, latitude: point.latitude },
      })),
    [points],
  );

  if (!drainMap.data)
    return <Waiting onRetry={drainMap.error ? () => void drainMap.refetch() : null} />;

  const current = latest.data ?? transect;
  const groups = transectGroupChoices(me, managed, organizationId, current?.workingGroup.id);
  if (current && !groups.some((group) => group.id === current.workingGroup.id)) {
    groups.push({ id: current.workingGroup.id, name: current.workingGroup.name });
  }
  return (
    <EditorBody
      key={`${current?.id ?? "new"}:${generation}`}
      mode={mode}
      transect={current}
      organizationId={organizationId}
      groups={groups}
      drains={drains}
      onReload={async () => {
        const result = await latest.refetch();
        // `refetch` does not throw: a failed one keeps the old transect, so the drawing stays.
        if (!result.isSuccess) return result.error ?? new Error("Reload failed");
        setGeneration((previous) => previous + 1);
        return null;
      }}
    />
  );
}

function EditorBody({
  mode,
  transect: loadedTransect,
  organizationId,
  groups,
  drains,
  onReload,
}: {
  mode: "new" | "edit";
  transect: Transect | undefined;
  organizationId: string;
  groups: WorkingGroupChoice[];
  drains: LineDrain[];
  /** Loads the transect again and starts a new draft from it; answers the error when it failed. */
  onReload(): Promise<unknown>;
}) {
  // The transect as the draft started from it: a later refetch (a live event) must not change the
  // `updatedAt` this save is checked against.
  const [transect] = useState(loadedTransect);
  const navigate = useNavigate();
  const network = useStreetNetwork(organizationId);
  const others = useTransectMap(organizationId, {});
  const draft = useTransectDraft({
    transect,
    organizationId,
    drains,
    network: network.data,
    defaultWorkingGroupId: groups[0]?.id,
  });

  // Hook-level callbacks: a resend after a passkey confirmation runs these, never `mutate`'s.
  const allowLeave = useRef(false);
  const onSaved = (saved: Transect) => {
    allowLeave.current = true;
    showToast(`Traject ${saved.name} is bewaard.`);
    void navigate(`/transects/${saved.id}/drains`);
  };
  const create = useCreateTransect({ onCreated: onSaved });
  const update = useUpdateTransect({ onSaved });
  const mutation = mode === "new" ? create : update;

  // One request per press, also for a double click before the button is disabled.
  const sending = useRef(false);
  useEffect(() => {
    if (mutation.status !== "pending") sending.current = false;
  }, [mutation.status]);

  const [attempted, setAttempted] = useState(false);
  const checkMessage = attempted ? draft.check() : null;
  const [confirmLeave, setConfirmLeave] = useState(false);
  const [reloading, setReloading] = useState(false);
  const [reloadError, setReloadError] = useState<unknown>(null);
  const confirmation = usePasskeyConfirmation();

  function save() {
    // While the confirmation is open, the save that waits for it is the one that goes out.
    if (sending.current || mutation.isPending || confirmation.open) return;
    setAttempted(true);
    if (draft.check() !== null) return;
    sending.current = true;
    const pairs = (positions: readonly (readonly number[])[]) =>
      positions.map((p): [number, number] => [p[0]!, p[1]!]);
    const route = {
      waypoints: { type: "MultiPoint" as const, coordinates: pairs(draft.waypoints) },
      line: { type: "LineString" as const, coordinates: pairs(draft.line) },
      drainIds: draft.drainIds,
    };
    if (!transect) {
      create.mutate({
        organizationId,
        body: {
          workingGroupId: draft.workingGroupId,
          name: draft.name,
          kind: "drain",
          active: draft.active,
          route,
        },
      });
    } else {
      update.mutate({
        transectId: transect.id,
        body: {
          updatedAt: transect.updatedAt,
          name: draft.name,
          workingGroupId: draft.workingGroupId,
          active: draft.active,
          ...(draft.routeChanged ? { route } : {}),
        },
      });
    }
  }

  const back = transect
    ? `/transects/${transect.id}/drains`
    : `/transects?organization=${organizationId}`;
  function cancel() {
    if (draft.dirty) setConfirmLeave(true);
    else leave();
  }
  function leave() {
    allowLeave.current = true;
    void navigate(back);
  }

  // Any other way out of a changed draft asks first: a link, the back button, a reload.
  const guarded = draft.dirty && !mutation.isPending && !allowLeave.current;
  const blocker = useBlocker(
    ({ currentLocation, nextLocation }) =>
      !allowLeave.current &&
      draft.dirty &&
      !mutation.isPending &&
      currentLocation.pathname !== nextLocation.pathname,
  );
  useEffect(() => {
    if (!guarded) return;
    const ask = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", ask);
    return () => window.removeEventListener("beforeunload", ask);
  }, [guarded]);

  const error = mutation.error;
  const code = apiErrorCode(error);
  const sentName = mutation.variables?.body.name;
  const nameError =
    code === "name_taken" && sentName === draft.name ? transectNameTakenMessage : undefined;
  const saveError =
    !error || isPasskeyRequired(error) || code === "name_taken" ? null : apiErrorMessage(code);

  const color = transect?.color ?? MAP_COLORS.accent;
  const lineId = transect?.id ?? "new";
  const { onTransect, alongNotOn } = draft.lists;
  const mapDrains = useMemo<MapDrain[]>(() => {
    const numbered = new Map(onTransect.map((drain, index) => [drain.id, index + 1]));
    const along = new Set(alongNotOn.map((drain) => drain.id));
    return drains.map((drain): MapDrain => {
      const number = numbered.get(drain.id);
      if (number !== undefined)
        return { id: drain.id, position: drain.position, variant: "numbered", color, number };
      return {
        id: drain.id,
        position: drain.position,
        variant: along.has(drain.id) ? "along" : "muted",
      };
    });
  }, [drains, onTransect, alongNotOn, color]);
  const mapTransects: MapTransect[] = [
    ...(others.data?.transects ?? [])
      .filter((other) => other.id !== lineId)
      .map((other) => ({
        id: other.id,
        line: other.line.coordinates,
        color: other.color,
        muted: true,
      })),
    ...(draft.line.length >= 2 ? [{ id: lineId, line: draft.line, color }] : []),
  ];
  // The map is mounted once, at the transect, or at the organization's drains for a new one.
  const [view] = useState<MapInitialView>(() => {
    const bounds = transect
      ? mapBounds({
          transects: [{ id: transect.id, line: transect.line.coordinates, color }],
          drains: [],
        })
      : mapBounds({ drains: mapDrains });
    return bounds ? { bounds, padding: 48 } : NETHERLANDS_VIEW;
  });

  const editorStatus = network.data ? draft.editor.status : network.isError ? "failed" : "loading";
  const groupName = groups.find((group) => group.id === draft.workingGroupId)?.name ?? "";
  const activeId = useId();
  const drainCount = draft.lists.onTransect.length;
  const listPath = `/transects?organization=${organizationId}`;

  return (
    <main className="mx-auto max-w-7xl p-4">
      <PageBreadcrumb
        items={
          transect
            ? [
                { label: "Trajecten", to: listPath },
                { label: transect.name, to: `/transects/${transect.id}` },
                { label: "Wijzig" },
              ]
            : [{ label: "Trajecten", to: listPath }, { label: "Nieuw traject" }]
        }
      />
      <div className="mb-6 flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold">{transect ? transect.name : "Nieuw traject"}</h1>
          <div className="flex flex-wrap items-center gap-2 text-lg text-muted-foreground">
            <span>
              {transectSubtitleParts({
                kind: transect?.kind ?? "drain",
                workingGroupName: groupName,
                drainCount,
                lengthM: draft.lengthM,
              })}
            </span>
            <span aria-hidden="true">·</span>
            <Switch id={activeId} checked={draft.active} onCheckedChange={draft.setActive} />
            <Label htmlFor={activeId} className="text-lg">
              Actief
            </Label>
          </div>
        </div>
        <div className="flex max-w-md flex-col items-end gap-2">
          {checkMessage ? (
            <p role="alert" className="text-lg font-medium text-destructive">
              {checkMessage}
            </p>
          ) : null}
          {saveError ? (
            <div role="alert" className="flex flex-col items-end gap-2">
              <p className="text-lg font-medium text-destructive">{saveError}</p>
              {code === "transect_changed" ? (
                <Button
                  size="lg"
                  variant="outline"
                  disabled={reloading}
                  onClick={() => {
                    setReloading(true);
                    setReloadError(null);
                    void onReload().then((failure) => {
                      setReloading(false);
                      setReloadError(failure);
                    });
                  }}
                >
                  Laad opnieuw
                </Button>
              ) : null}
              {code === "transect_changed" && reloadError ? (
                <p className="text-lg font-medium text-destructive">
                  {apiErrorMessage(apiErrorCode(reloadError))}
                </p>
              ) : null}
            </div>
          ) : null}
          <div className="flex gap-2">
            <Button size="lg" variant="outline" onClick={cancel}>
              Annuleer
            </Button>
            <Button size="lg" disabled={mutation.isPending} onClick={save}>
              Bewaar
            </Button>
          </div>
        </div>
      </div>
      <MapSplitLayout
        mapShare="half"
        table={
          <div className="flex flex-col gap-6">
            <TransectFields
              name={draft.name}
              onNameChange={draft.setName}
              nameError={nameError}
              workingGroups={groups}
              workingGroupId={draft.workingGroupId}
              onWorkingGroupChange={draft.setWorkingGroupId}
            />
            <TransectDrainList
              heading={`Putten op dit traject (${drainCount}), in loopvolgorde`}
              mode="onTransect"
              drains={draft.lists.onTransect}
              onRemove={draft.remove}
            />
            <TransectDrainList
              heading={`Langs dit traject, niet erop (${draft.lists.alongNotOn.length})`}
              mode="along"
              drains={draft.lists.alongNotOn}
              onAdd={draft.add}
            />
            <p className="text-lg text-muted-foreground">
              {transectCountsText(drainCount, draft.lengthM)}
            </p>
          </div>
        }
        map={
          <MapView
            ariaLabel="Kaart van het traject"
            view={view}
            drains={mapDrains}
            transects={mapTransects}
            waypoints={draft.waypoints.map(([longitude, latitude]) => ({
              longitude: longitude!,
              latitude: latitude!,
            }))}
            onMapClick={draft.editor.addPoint}
            onMapPointerMove={draft.editor.previewAt}
            previewLine={draft.editor.preview ? { line: draft.editor.preview, color } : null}
            instructions={
              <RouteEditorBox
                status={editorStatus}
                canUndo={draft.editor.canUndo}
                onUndo={draft.editor.undo}
                onStartOver={draft.editor.startOver}
                onRetry={() => void network.refetch()}
                limitMessage={draft.editor.limit ? limitMessages[draft.editor.limit] : undefined}
              />
            }
          />
        }
      />
      <ConfirmDialog
        open={confirmLeave || blocker.state === "blocked"}
        title="Je wijzigingen weggooien?"
        text="Wat je hebt getekend en gewijzigd, wordt niet bewaard."
        cancelLabel="Terug"
        confirmLabel="Gooi weg"
        destructive
        onCancel={() => {
          setConfirmLeave(false);
          if (blocker.state === "blocked") blocker.reset();
        }}
        onConfirm={() => {
          setConfirmLeave(false);
          if (blocker.state === "blocked") {
            allowLeave.current = true;
            blocker.proceed();
          } else leave();
        }}
      />
    </main>
  );
}
