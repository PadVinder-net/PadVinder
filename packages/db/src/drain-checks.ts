import {
  CHECK_CHANGE_WINDOW_MS,
  type CheckLocation,
  type DrainCheck,
  type DrainCheckAnimal,
  type DrainCheckOutcome,
  type FailureReason,
} from "@padvinder/contracts";
import { and, asc, inArray, isNull, sql, type SQL } from "drizzle-orm";
import type { Db, DbTransaction } from "./client";
import { drainCheckAnimals, drainChecks } from "./schema";

/** A drain check as stored, with its animals. Moments are `Date`s; `toDrainCheck` makes the answer. */
export type DrainCheckRecord = {
  id: string;
  organizationId: string;
  drainId: string;
  roundId: string | null;
  userId: string;
  /** When the person tapped, by the app's clock. */
  observedAt: Date;
  /** When the server received it. */
  receivedAt: Date;
  /** Equals `receivedAt` until a change. */
  updatedAt: Date;
  /** `updated_at` after `received_at`, compared in PostgreSQL (microseconds, not milliseconds). */
  changed: boolean;
  outcome: DrainCheckOutcome;
  failureReason: FailureReason | null;
  failureText: string | null;
  note: string | null;
  location: CheckLocation | null;
  animals: DrainCheckAnimal[];
  deletedAt: Date | null;
};

/**
 * The checks matching `where` with their animals, by `observedAt` (then ID). Removed checks are
 * left out unless `includeRemoved`.
 */
export async function selectDrainChecks(
  db: Db | DbTransaction,
  where: SQL | undefined,
  options: { includeRemoved?: boolean } = {},
): Promise<DrainCheckRecord[]> {
  const rows = await db
    .select({
      id: drainChecks.id,
      organizationId: drainChecks.organizationId,
      drainId: drainChecks.drainId,
      roundId: drainChecks.roundId,
      userId: drainChecks.userId,
      observedAt: drainChecks.observedAt,
      receivedAt: drainChecks.receivedAt,
      updatedAt: drainChecks.updatedAt,
      changed: sql<boolean>`${drainChecks.updatedAt} > ${drainChecks.receivedAt}`,
      outcome: drainChecks.outcome,
      failureReason: drainChecks.failureReason,
      failureText: drainChecks.failureText,
      note: drainChecks.note,
      location: drainChecks.location,
      locationAccuracyM: drainChecks.locationAccuracyM,
      deletedAt: drainChecks.deletedAt,
    })
    .from(drainChecks)
    .where(options.includeRemoved ? where : and(where, isNull(drainChecks.deletedAt)))
    .orderBy(asc(drainChecks.observedAt), asc(drainChecks.id));
  if (rows.length === 0) return [];

  const animalRows = await db
    .select({
      drainCheckId: drainCheckAnimals.drainCheckId,
      kind: drainCheckAnimals.kind,
      speciesId: drainCheckAnimals.speciesId,
      otherName: drainCheckAnimals.otherName,
      condition: drainCheckAnimals.condition,
      count: drainCheckAnimals.count,
    })
    .from(drainCheckAnimals)
    .where(
      inArray(
        drainCheckAnimals.drainCheckId,
        rows.map((row) => row.id),
      ),
    )
    .orderBy(asc(drainCheckAnimals.id));
  const animalsOf = new Map<string, DrainCheckAnimal[]>();
  for (const row of animalRows) {
    const condition = row.condition as DrainCheckAnimal["condition"];
    const animal: DrainCheckAnimal =
      row.kind === "species"
        ? { kind: "species", speciesId: row.speciesId!, condition, count: row.count }
        : row.kind === "other"
          ? { kind: "other", otherName: row.otherName!, condition, count: row.count }
          : { kind: "unknown", condition, count: row.count };
    const list = animalsOf.get(row.drainCheckId) ?? [];
    list.push(animal);
    animalsOf.set(row.drainCheckId, list);
  }

  return rows.map(({ location, locationAccuracyM, ...row }) => ({
    ...row,
    outcome: row.outcome as DrainCheckOutcome,
    failureReason: row.failureReason as FailureReason | null,
    // A position is stored with its accuracy; a check without one has neither.
    location:
      location && locationAccuracyM !== null
        ? { longitude: location.x, latitude: location.y, accuracyM: locationAccuracyM }
        : null,
    animals: animalsOf.get(row.id) ?? [],
  }));
}

/**
 * The check as its maker sees it. The maker may change it until `CHECK_CHANGE_WINDOW_MS` after
 * it arrived; it counts as changed once `updatedAt` is after `receivedAt`. `now` is the moment of
 * the answer: the window itself depends only on `receivedAt`.
 */
export function toDrainCheck(record: DrainCheckRecord, _now: Date): DrainCheck {
  return {
    id: record.id,
    drainId: record.drainId,
    roundId: record.roundId,
    observedAt: record.observedAt.toISOString(),
    receivedAt: record.receivedAt.toISOString(),
    updatedAt: record.updatedAt.toISOString(),
    changed: record.changed,
    outcome: record.outcome,
    failureReason: record.failureReason,
    failureText: record.failureText,
    note: record.note,
    animals: record.animals,
    location: record.location,
    mayChangeUntil: new Date(record.receivedAt.getTime() + CHECK_CHANGE_WINDOW_MS).toISOString(),
  };
}
