import {
  CHECK_CHANGE_WINDOW_MS,
  checkContentIssues,
  type CheckLocation,
  type CreateDrainCheckRequest,
  type DrainCheck,
  type DrainCheckAnimal,
  type DrainCheckOutcome,
  type FailureReason,
  type UpdateDrainCheckRequest,
} from "@padvinder/contracts";
import { and, asc, eq, gt, inArray, isNull, lt, type SQL } from "drizzle-orm";
import type { Db, DbTransaction } from "./client";
import { notifyDrainChecksChanged } from "./notifications";
import { lockRoundsOfUser } from "./rounds";
import { drainCheckAnimals, drainChecks, drains, rounds, species } from "./schema";
import { isUniqueViolation } from "./unique-violation";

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
      changed: gt(drainChecks.updatedAt, drainChecks.receivedAt).mapWith(Boolean),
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

export type ContentIssue = { path: string; message: string };

export type RecordDrainCheckResult =
  | { outcome: "created" | "existing"; check: DrainCheckRecord }
  | {
      outcome:
        | "id_in_use"
        | "drain_not_found"
        | "round_unknown"
        | "round_not_own"
        | "drain_outside_round";
    };

export type ChangeDrainCheckResult =
  | { outcome: "changed" | "unchanged"; check: DrainCheckRecord }
  | { outcome: "not_found" | "locked" }
  | { outcome: "invalid"; issues: ContentIssue[] };

/** The check with this `id`, of any user, removed or not; or null. */
export async function findDrainCheck(
  db: Db | DbTransaction,
  id: string,
): Promise<DrainCheckRecord | null> {
  const [record] = await selectDrainChecks(db, eq(drainChecks.id, id), { includeRemoved: true });
  return record ?? null;
}

/** The user's own check, not removed; null for anyone else's, a removed or an unknown one. */
export async function getOwnDrainCheck(
  db: Db | DbTransaction,
  input: { checkId: string; userId: string },
): Promise<DrainCheckRecord | null> {
  const [record] = await selectDrainChecks(
    db,
    and(eq(drainChecks.id, input.checkId), eq(drainChecks.userId, input.userId)),
  );
  return record ?? null;
}

/** What `drainCheck.record` decides on: the drain's organization, or null for an unknown drain. */
export async function getDrainCheckTarget(
  db: Db | DbTransaction,
  drainId: string,
): Promise<{ organizationId: string } | null> {
  const [row] = await db
    .select({ organizationId: drains.organizationId })
    .from(drains)
    .where(eq(drains.id, drainId));
  return row ?? null;
}

/**
 * An issue at `animals.{i}.speciesId` for every animal whose species does not exist. A species
 * that was switched off still counts: it is never deleted, and a phone may hold the old list.
 */
export async function unknownSpeciesIssues(
  db: Db | DbTransaction,
  animals: DrainCheckAnimal[],
): Promise<ContentIssue[]> {
  const ids = [
    ...new Set(animals.flatMap((animal) => (animal.kind === "species" ? [animal.speciesId] : []))),
  ];
  if (ids.length === 0) return [];
  const found = await db.select({ id: species.id }).from(species).where(inArray(species.id, ids));
  const known = new Set(found.map((row) => row.id));
  return animals.flatMap((animal, i) =>
    animal.kind === "species" && !known.has(animal.speciesId)
      ? [{ path: `animals.${i}.speciesId`, message: "Unknown species" }]
      : [],
  );
}

function animalRows(drainCheckId: string, animals: DrainCheckAnimal[]) {
  return animals.map((animal) => ({
    drainCheckId,
    kind: animal.kind,
    speciesId: animal.kind === "species" ? animal.speciesId : null,
    otherName: animal.kind === "other" ? animal.otherName : null,
    condition: animal.condition,
    count: animal.count,
  }));
}

/**
 * Records a drain check, idempotently: `id` comes from the app and is the same on every resend.
 * Under the per-user lock of `lockRoundsOfUser` (so a person's round start and checks never
 * interleave), in one transaction:
 *
 * 1. A check with this `id` exists: `existing` for the same user (changes nothing, also when it
 *    was removed since), `id_in_use` for another user.
 * 2. The drain: `drain_not_found` when missing. Drains are never deleted, so no drains lock.
 * 3. With `roundId`: an unknown round is `round_unknown` (its start may still be in the queue),
 *    another person's `round_not_own`, a round of another organization than the drain's
 *    `drain_outside_round`.
 * 4. Inserts the check (`received_at = updated_at = now`) and its animals: `created`. A running
 *    round's `last_activity_at` becomes the later of itself and `observed_at`; an ended round
 *    stays ended as it was.
 *
 * Sends `drain-checks-changed`. The caller decides the permission and checks the species
 * (`unknownSpeciesIssues`). An insert that meets a row another transaction committed meanwhile
 * (the same `id` from another user) is caught, and the steps run once more.
 */
export async function recordDrainCheck(
  db: Db,
  input: CreateDrainCheckRequest & { userId: string; now: Date },
): Promise<RecordDrainCheckResult> {
  try {
    return await tryRecordDrainCheck(db, input);
  } catch (error) {
    if (!isUniqueViolation(error)) throw error;
    return tryRecordDrainCheck(db, input);
  }
}

function tryRecordDrainCheck(
  db: Db,
  input: CreateDrainCheckRequest & { userId: string; now: Date },
): Promise<RecordDrainCheckResult> {
  return db.transaction(async (tx): Promise<RecordDrainCheckResult> => {
    await lockRoundsOfUser(tx, input.userId);

    const stored = await findDrainCheck(tx, input.id);
    if (stored) {
      if (stored.userId !== input.userId) return { outcome: "id_in_use" };
      return { outcome: "existing", check: stored };
    }

    const target = await getDrainCheckTarget(tx, input.drainId);
    if (!target) return { outcome: "drain_not_found" };

    const observedAt = new Date(input.observedAt);
    if (input.roundId !== null) {
      const [round] = await tx
        .select({ userId: rounds.userId, organizationId: rounds.organizationId })
        .from(rounds)
        .where(eq(rounds.id, input.roundId));
      if (!round) return { outcome: "round_unknown" };
      if (round.userId !== input.userId) return { outcome: "round_not_own" };
      if (round.organizationId !== target.organizationId) return { outcome: "drain_outside_round" };
    }

    await tx.insert(drainChecks).values({
      id: input.id,
      organizationId: target.organizationId,
      drainId: input.drainId,
      roundId: input.roundId,
      userId: input.userId,
      observedAt,
      receivedAt: input.now,
      updatedAt: input.now,
      outcome: input.outcome,
      failureReason: input.failureReason,
      failureText: input.failureText,
      note: input.note,
      location: input.location ? { x: input.location.longitude, y: input.location.latitude } : null,
      locationAccuracyM: input.location?.accuracyM ?? null,
    });
    if (input.animals.length > 0) {
      await tx.insert(drainCheckAnimals).values(animalRows(input.id, input.animals));
    }
    if (input.roundId !== null) {
      await tx
        .update(rounds)
        .set({ lastActivityAt: observedAt })
        .where(
          and(
            eq(rounds.id, input.roundId),
            isNull(rounds.endedAt),
            lt(rounds.lastActivityAt, observedAt),
          ),
        );
    }
    await notifyDrainChecksChanged(tx, target.organizationId, input.drainId);

    const created = await findDrainCheck(tx, input.id);
    return { outcome: "created", check: created! };
  });
}

/** Locks the check's row and says whether `userId` may still change it. */
async function lockOwnCheck(
  tx: DbTransaction,
  input: { checkId: string; userId: string; now: Date },
): Promise<
  | { state: "not_found" }
  | { state: "removed" }
  | { state: "locked" }
  | { state: "open"; organizationId: string; drainId: string }
> {
  const [row] = await tx
    .select({
      userId: drainChecks.userId,
      organizationId: drainChecks.organizationId,
      drainId: drainChecks.drainId,
      receivedAt: drainChecks.receivedAt,
      deletedAt: drainChecks.deletedAt,
    })
    .from(drainChecks)
    .where(eq(drainChecks.id, input.checkId))
    .for("update");
  if (!row || row.userId !== input.userId) return { state: "not_found" };
  if (row.deletedAt) return { state: "removed" };
  if (input.now.getTime() - row.receivedAt.getTime() > CHECK_CHANGE_WINDOW_MS) {
    return { state: "locked" };
  }
  return { state: "open", organizationId: row.organizationId, drainId: row.drainId };
}

/** One string per animal, in order, so two lists compare by value. */
const animalsKey = (animals: DrainCheckAnimal[]) =>
  JSON.stringify(
    animals.map((animal) => [
      animal.kind,
      animal.kind === "species" ? animal.speciesId : null,
      animal.kind === "other" ? animal.otherName : null,
      animal.condition,
      animal.count,
    ]),
  );

/**
 * Changes the user's own check in place, within `CHECK_CHANGE_WINDOW_MS` of its arrival. Locks its
 * row. Someone else's, an unknown or a removed check is `not_found`; a late one `locked`. The
 * present fields go over the stored content and the result must pass `checkContentIssues` and have
 * known species (`invalid` with the issues otherwise). An equal result is `unchanged`: no
 * `updated_at`, no event. Else it writes the content (the animals only when `animals` was sent),
 * sets `updated_at = now` and sends `drain-checks-changed`. The drain, round, moment and position
 * never change.
 */
export function changeDrainCheck(
  db: Db,
  input: { checkId: string; userId: string; now: Date; change: UpdateDrainCheckRequest },
): Promise<ChangeDrainCheckResult> {
  return db.transaction(async (tx): Promise<ChangeDrainCheckResult> => {
    const lock = await lockOwnCheck(tx, input);
    if (lock.state === "not_found" || lock.state === "removed") return { outcome: "not_found" };
    if (lock.state === "locked") return { outcome: "locked" };

    const stored = (await findDrainCheck(tx, input.checkId))!;
    const { change } = input;
    const merged = {
      outcome: change.outcome ?? stored.outcome,
      failureReason:
        change.failureReason !== undefined ? change.failureReason : stored.failureReason,
      failureText: change.failureText !== undefined ? change.failureText : stored.failureText,
      note: change.note !== undefined ? change.note : stored.note,
      animals: change.animals ?? stored.animals,
    };
    const issues = [
      ...checkContentIssues(merged),
      ...(change.animals ? await unknownSpeciesIssues(tx, change.animals) : []),
    ];
    if (issues.length > 0) return { outcome: "invalid", issues };

    const animalsChanged = animalsKey(merged.animals) !== animalsKey(stored.animals);
    if (
      merged.outcome === stored.outcome &&
      merged.failureReason === stored.failureReason &&
      merged.failureText === stored.failureText &&
      merged.note === stored.note &&
      !animalsChanged
    ) {
      return { outcome: "unchanged", check: stored };
    }

    await tx
      .update(drainChecks)
      .set({
        outcome: merged.outcome,
        failureReason: merged.failureReason,
        failureText: merged.failureText,
        note: merged.note,
        updatedAt: input.now,
      })
      .where(eq(drainChecks.id, input.checkId));
    if (animalsChanged) {
      await tx.delete(drainCheckAnimals).where(eq(drainCheckAnimals.drainCheckId, input.checkId));
      if (merged.animals.length > 0) {
        await tx.insert(drainCheckAnimals).values(animalRows(input.checkId, merged.animals));
      }
    }
    await notifyDrainChecksChanged(tx, lock.organizationId, lock.drainId);
    return { outcome: "changed", check: (await findDrainCheck(tx, input.checkId))! };
  });
}

/**
 * Removes the user's own check: sets `deleted_at = now` and `deleted_by`, and sends
 * `drain-checks-changed`. Locks its row. An already removed own check is `unchanged`, also after
 * the window, so a resend of the removal never fails. Else as `changeDrainCheck`: `not_found` for
 * someone else's or an unknown check, `locked` after `CHECK_CHANGE_WINDOW_MS`.
 */
export function removeDrainCheck(
  db: Db,
  input: { checkId: string; userId: string; now: Date },
): Promise<"removed" | "unchanged" | "not_found" | "locked"> {
  return db.transaction(async (tx) => {
    const lock = await lockOwnCheck(tx, input);
    if (lock.state === "removed") return "unchanged";
    if (lock.state !== "open") return lock.state;
    await tx
      .update(drainChecks)
      .set({ deletedAt: input.now, deletedBy: input.userId })
      .where(eq(drainChecks.id, input.checkId));
    await notifyDrainChecksChanged(tx, lock.organizationId, lock.drainId);
    return "removed";
  });
}
