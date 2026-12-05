import type { CreateDrainCheckRequest, RoundDetail, RoundDrain } from "@padvinder/contracts";
import type { KnownCheck, RoundRow, RoundSummaryModel } from "@padvinder/ui";
import type { FieldQueueItem } from "../../lib/field-queue/queue-item";
import { knownChecks } from "../../lib/known-checks";

export type RoundView = {
  /** The route's drains in walking order, then the extra drains in check order. */
  rows: RoundRow[];
  nextDrainId: string | null;
  checkedCount: number;
  total: number;
  summary: RoundSummaryModel;
};

function totalsKey(animal: KnownCheck["animals"][number]): string {
  return animal.kind === "species"
    ? `species:${animal.speciesId}`
    : animal.kind === "other"
      ? `other:${animal.otherName}`
      : "unknown";
}

/** A drain only a queued check knows: what its item holds, the rest empty. */
function drainFromQueue(item: FieldQueueItem | undefined, drainId: string): RoundDrain {
  const body = item?.request.body as CreateDrainCheckRequest | null | undefined;
  return {
    id: drainId,
    municipalId: item?.subject.municipalId ?? "",
    type: null,
    street: null,
    houseNumber: null,
    // Unknown until the server answers; the check's own position is the best guess.
    longitude: body?.location?.longitude ?? 0,
    latitude: body?.location?.latitude ?? 0,
    position: null,
  };
}

export function roundView(
  detail: RoundDetail,
  items: readonly FieldQueueItem[],
  now: Date,
): RoundView {
  const roundId = detail.round.id;
  const checks = knownChecks(detail.checks, items, now)
    .filter((check) => check.roundId === roundId)
    .sort((a, b) => Date.parse(a.observedAt) - Date.parse(b.observedAt));

  // The latest check per drain wins; `checks` is in time order.
  const latest = new Map<string, KnownCheck>();
  for (const check of checks) latest.set(check.drainId, check);

  const routeIds = new Set(detail.drains.map((drain) => drain.id));
  const known = new Map<string, RoundDrain>(
    [...detail.drains, ...detail.extraDrains].map((drain) => [drain.id, drain]),
  );
  const queuedCreate = (drainId: string) =>
    items.find(
      (item) =>
        item.state === "waiting" &&
        item.kind === "drainCheck.create" &&
        item.subject.drainId === drainId,
    );

  const rows: RoundRow[] = detail.drains.map((drain) => ({
    drain,
    check: latest.get(drain.id) ?? null,
  }));
  for (const [drainId, check] of latest) {
    if (routeIds.has(drainId)) continue;
    rows.push({
      drain: known.get(drainId) ?? drainFromQueue(queuedCreate(drainId), drainId),
      check,
    });
  }

  const routeRows = rows.slice(0, detail.drains.length);
  const totals = new Map<string, RoundSummaryModel["animalTotals"][number]>();
  const summary: RoundSummaryModel = {
    animals: 0,
    empty: 0,
    failed: 0,
    notChecked: routeRows.filter((row) => row.check === null).length,
    animalTotals: [],
  };
  for (const { check } of rows) {
    if (check === null) continue;
    if (check.outcome === "animals") summary.animals += 1;
    else if (check.outcome === "empty") summary.empty += 1;
    else summary.failed += 1;
    for (const animal of check.animals) {
      const key = totalsKey(animal);
      let total = totals.get(key);
      if (total === undefined) {
        total = {
          key,
          kind: animal.kind,
          ...(animal.kind === "species" ? { speciesId: animal.speciesId } : {}),
          ...(animal.kind === "other" ? { otherName: animal.otherName } : {}),
          alive: 0,
          dead: 0,
        };
        totals.set(key, total);
      }
      total[animal.condition] += animal.count;
    }
  }
  summary.animalTotals = [...totals.values()];

  return {
    rows,
    nextDrainId: routeRows.find((row) => row.check === null)?.drain.id ?? null,
    checkedCount: routeRows.length - summary.notChecked,
    total: routeRows.length,
    summary,
  };
}
