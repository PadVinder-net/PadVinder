import {
  ROUND_IDLE_CLOSE_MS,
  type Round,
  type RoundDetail,
  type RoundDrain,
  type RunningRoundResponse,
  type TransectKind,
} from "@padvinder/contracts";
import { and, asc, eq, inArray, isNull, lt, notInArray } from "drizzle-orm";
import type { Db, DbTransaction } from "./client";
import { selectDrainChecks, toDrainCheck } from "./drain-checks";
import { notifyRoundsChanged } from "./notifications";
import { drainChecks, drains, rounds, transectDrains, transects } from "./schema";
import { isUniqueViolation } from "./unique-violation";
import { advisoryXactLock, naturalOrder } from "./sql";

// The first key of the two-key advisory lock: a fixed number for "rounds of one user". Login
// codes use 7_310_001, membership requests 7_310_002, safety clearances 7_310_004.
const LOCK_CLASS = 7_310_003;

export type RoundRecord = {
  id: string;
  organizationId: string;
  transectId: string;
  userId: string;
  /** The tap on Start ronde, by the app's clock. */
  startedAt: Date;
  /** Null while it runs. */
  endedAt: Date | null;
  endedBy: "person" | "system" | null;
  /** The later of `startedAt` and the newest `observedAt` of its checks; kept by the server. */
  lastActivityAt: Date;
  /** When the server received the start. */
  receivedAt: Date;
};

export type StartRoundResult =
  | { outcome: "created" | "existing"; round: RoundRecord }
  | { outcome: "id_in_use" | "transect_not_found" | "transect_not_walkable" };

export type StopRoundResult =
  | { outcome: "stopped" | "unchanged"; round: RoundRecord }
  | { outcome: "not_found" | "invalid_end" };

const columns = {
  id: rounds.id,
  organizationId: rounds.organizationId,
  transectId: rounds.transectId,
  userId: rounds.userId,
  startedAt: rounds.startedAt,
  endedAt: rounds.endedAt,
  endedBy: rounds.endedBy,
  lastActivityAt: rounds.lastActivityAt,
  receivedAt: rounds.receivedAt,
};

type RoundRow = Omit<RoundRecord, "endedBy"> & { endedBy: string | null };

const toRecord = (row: RoundRow): RoundRecord => ({
  ...row,
  endedBy: row.endedBy as RoundRecord["endedBy"],
});

/** The round as the API answers it: without its user and the moment it arrived. */
export function toRound(record: RoundRecord): Round {
  return {
    id: record.id,
    organizationId: record.organizationId,
    transectId: record.transectId,
    startedAt: record.startedAt.toISOString(),
    endedAt: record.endedAt?.toISOString() ?? null,
    endedBy: record.endedBy,
    lastActivityAt: record.lastActivityAt.toISOString(),
  };
}

/** The round with this `id`, of any user, or null. */
export async function findRound(db: Db | DbTransaction, id: string): Promise<RoundRecord | null> {
  const [row] = await db.select(columns).from(rounds).where(eq(rounds.id, id));
  return row ? toRecord(row) : null;
}

/** What `round.start` decides on: the transect's organization and working group, and its kind. */
export async function getRoundTarget(
  db: Db | DbTransaction,
  transectId: string,
): Promise<{ organizationId: string; workingGroupId: string; kind: TransectKind } | null> {
  const [row] = await db
    .select({
      organizationId: transects.organizationId,
      workingGroupId: transects.workingGroupId,
      kind: transects.kind,
    })
    .from(transects)
    .where(eq(transects.id, transectId));
  return row ? { ...row, kind: row.kind as TransectKind } : null;
}

/**
 * Holds a lock on the field writes of one user until the transaction ends: their rounds and their
 * drain checks (`recordDrainCheck`), so a start and a check of the same person never interleave.
 */
export async function lockRoundsOfUser(tx: DbTransaction, userId: string): Promise<void> {
  await advisoryXactLock(tx, LOCK_CLASS, userId);
}

/**
 * Starts a round, idempotently: `id` comes from the app and is the same on every resend. Under a
 * lock per user, in one transaction:
 *
 * 1. A round with this `id` exists: `existing` for the same user (changes nothing), `id_in_use`
 *    for another user.
 * 2. The transect: `transect_not_found` when missing, `transect_not_walkable` when it is not a
 *    drain route. An inactive one may be walked.
 * 3. A running round of the same user ends at its `last_activity_at`, by the system.
 * 4. Inserts the round with `last_activity_at = started_at` and `received_at = now`: `created`.
 *
 * Sends `rounds-changed` for every round it started or ended. The caller decides the permission.
 * An insert that meets a row another transaction committed meanwhile (the same `id` from another
 * user) is caught, and the steps run once more in a new transaction.
 */
export async function startRound(
  db: Db,
  input: { id: string; userId: string; transectId: string; startedAt: Date; now: Date },
): Promise<StartRoundResult> {
  try {
    return await tryStartRound(db, input);
  } catch (error) {
    if (!isUniqueViolation(error)) throw error;
    return tryStartRound(db, input);
  }
}

function tryStartRound(
  db: Db,
  input: { id: string; userId: string; transectId: string; startedAt: Date; now: Date },
): Promise<StartRoundResult> {
  return db.transaction(async (tx): Promise<StartRoundResult> => {
    await lockRoundsOfUser(tx, input.userId);

    const stored = await findRound(tx, input.id);
    if (stored) {
      if (stored.userId !== input.userId) return { outcome: "id_in_use" };
      return { outcome: "existing", round: stored };
    }

    const target = await getRoundTarget(tx, input.transectId);
    if (!target) return { outcome: "transect_not_found" };
    if (target.kind !== "drain") return { outcome: "transect_not_walkable" };

    const ended = await tx
      .update(rounds)
      .set({ endedAt: rounds.lastActivityAt, endedBy: "system" })
      .where(and(eq(rounds.userId, input.userId), isNull(rounds.endedAt)))
      .returning({ organizationId: rounds.organizationId, transectId: rounds.transectId });
    for (const round of ended) {
      await notifyRoundsChanged(tx, round.organizationId, round.transectId);
    }

    const [created] = await tx
      .insert(rounds)
      .values({
        id: input.id,
        organizationId: target.organizationId,
        transectId: input.transectId,
        userId: input.userId,
        startedAt: input.startedAt,
        lastActivityAt: input.startedAt,
        receivedAt: input.now,
      })
      .returning(columns);
    await notifyRoundsChanged(tx, target.organizationId, input.transectId);
    return { outcome: "created", round: toRecord(created!) };
  });
}

/**
 * Stops the user's round at `endedAt`, by the person. Locks the round's row. Someone else's or an
 * unknown round is `not_found`. An ended round is `unchanged` and keeps its first `ended_at`, so
 * a resend never moves it. An `endedAt` before `started_at` is `invalid_end`.
 */
export function stopRound(
  db: Db,
  input: { roundId: string; userId: string; endedAt: Date },
): Promise<StopRoundResult> {
  return db.transaction(async (tx): Promise<StopRoundResult> => {
    const [row] = await tx
      .select(columns)
      .from(rounds)
      .where(eq(rounds.id, input.roundId))
      .for("update");
    if (!row || row.userId !== input.userId) return { outcome: "not_found" };
    const round = toRecord(row);
    if (round.endedAt) return { outcome: "unchanged", round };
    if (input.endedAt.getTime() < round.startedAt.getTime()) return { outcome: "invalid_end" };

    const [stopped] = await tx
      .update(rounds)
      .set({ endedAt: input.endedAt, endedBy: "person" })
      .where(eq(rounds.id, input.roundId))
      .returning(columns);
    await notifyRoundsChanged(tx, round.organizationId, round.transectId);
    return { outcome: "stopped", round: toRecord(stopped!) };
  });
}

/**
 * Ends every running round whose last activity lies more than `ROUND_IDLE_CLOSE_MS` before `now`,
 * at that last activity, by the system. Sends `rounds-changed` once per transect, in the same
 * transaction. Returns the number of rounds it ended.
 */
export function closeIdleRounds(db: Db, now: Date): Promise<number> {
  const before = new Date(now.getTime() - ROUND_IDLE_CLOSE_MS);
  return db.transaction(async (tx) => {
    const closed = await tx
      .update(rounds)
      .set({ endedAt: rounds.lastActivityAt, endedBy: "system" })
      .where(and(isNull(rounds.endedAt), lt(rounds.lastActivityAt, before)))
      .returning({ organizationId: rounds.organizationId, transectId: rounds.transectId });
    const pairs = new Map<string, { organizationId: string; transectId: string }>();
    for (const round of closed) {
      pairs.set(`${round.organizationId}|${round.transectId}`, round);
    }
    for (const pair of pairs.values()) {
      await notifyRoundsChanged(tx, pair.organizationId, pair.transectId);
    }
    return closed.length;
  });
}

/** The user's running round with its transect's name, or null. */
export async function getRunningRound(
  db: Db,
  userId: string,
): Promise<RunningRoundResponse["round"]> {
  const [row] = await db
    .select({ ...columns, transectName: transects.name })
    .from(rounds)
    .innerJoin(transects, eq(transects.id, rounds.transectId))
    .where(and(eq(rounds.userId, userId), isNull(rounds.endedAt)));
  if (!row) return null;
  const { transectName, ...round } = row;
  return { ...toRound(toRecord(round)), transectName };
}

const roundDrainColumns = {
  id: drains.id,
  municipalId: drains.municipalId,
  type: drains.type,
  street: drains.street,
  houseNumber: drains.houseNumber,
  location: drains.location,
};

type RoundDrainRow = {
  id: string;
  municipalId: string;
  type: string | null;
  street: string | null;
  houseNumber: string | null;
  location: { x: number; y: number };
  position: number | null;
};

const toRoundDrain = ({ location, ...row }: RoundDrainRow): RoundDrain => ({
  ...row,
  longitude: location.x,
  latitude: location.y,
});

/**
 * The round with its transect, the transect's drains in walking order, the round's checks (removed
 * ones left out) by `observedAt`, and the drains it checked that are not on the transect. Also the
 * round's `userId`, for the route to decide on; null when there is no such round.
 */
export async function getRoundDetail(
  db: Db,
  roundId: string,
): Promise<(RoundDetail & { userId: string }) | null> {
  const [row] = await db
    .select({
      ...columns,
      transectName: transects.name,
      transectKind: transects.kind,
      transectColor: transects.color,
      transectLengthM: transects.lengthM,
      transectLine: transects.line,
    })
    .from(rounds)
    .innerJoin(transects, eq(transects.id, rounds.transectId))
    .where(eq(rounds.id, roundId));
  if (!row) return null;
  const { transectName, transectKind, transectColor, transectLengthM, transectLine, ...round } =
    row;

  const onRoute = await db
    .select({ ...roundDrainColumns, position: transectDrains.position })
    .from(transectDrains)
    .innerJoin(drains, eq(drains.id, transectDrains.drainId))
    .where(eq(transectDrains.transectId, round.transectId))
    .orderBy(asc(transectDrains.position));
  const checkedInRound = db
    .select({ drainId: drainChecks.drainId })
    .from(drainChecks)
    .where(and(eq(drainChecks.roundId, roundId), isNull(drainChecks.deletedAt)));
  const onTransect = db
    .select({ drainId: transectDrains.drainId })
    .from(transectDrains)
    .where(eq(transectDrains.transectId, round.transectId));
  const extra = await db
    .select(roundDrainColumns)
    .from(drains)
    .where(and(inArray(drains.id, checkedInRound), notInArray(drains.id, onTransect)))
    // A collation has no Drizzle operator.
    .orderBy(naturalOrder(drains.municipalId), drains.id);
  const checks = await selectDrainChecks(db, eq(drainChecks.roundId, roundId));

  return {
    userId: round.userId,
    round: toRound(toRecord(round)),
    transect: {
      id: round.transectId,
      name: transectName,
      kind: transectKind as TransectKind,
      color: transectColor,
      lengthM: transectLengthM,
      line: {
        type: "LineString",
        coordinates: transectLine.coordinates.map(([x, y]) => [x!, y!]),
      },
    },
    drains: onRoute.map(toRoundDrain),
    checks: checks.map(toDrainCheck),
    extraDrains: extra.map((row) => toRoundDrain({ ...row, position: null })),
  };
}
