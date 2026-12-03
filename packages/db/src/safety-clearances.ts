import { SAFETY_TEST, seasonOf } from "@padvinder/contracts";
import { and, desc, eq, gte, sql } from "drizzle-orm";
import type { Db, DbTransaction } from "./client";
import { safetyClearances } from "./schema";

// The first key of the two-key advisory lock: a fixed number for "safety clearances of one
// user". Login codes use 7_310_001, membership requests 7_310_002, rounds 7_310_003.
const LOCK_CLASS = 7_310_004;

export type SafetyClearanceRecord = {
  id: string;
  userId: string;
  /** The season of `passedAt`, in Amsterdam. */
  season: number;
  testVersion: number;
  /** When the person tapped "Ik ga akkoord", by the app's clock. */
  passedAt: Date;
  /** When the server received it. */
  receivedAt: Date;
};

export type RecordSafetyClearanceResult =
  | { outcome: "created" | "existing"; clearance: SafetyClearanceRecord }
  | { outcome: "id_in_use" };

const columns = {
  id: safetyClearances.id,
  userId: safetyClearances.userId,
  season: safetyClearances.season,
  testVersion: safetyClearances.testVersion,
  passedAt: safetyClearances.passedAt,
  receivedAt: safetyClearances.receivedAt,
};

/** True for PostgreSQL's unique_violation (23505), also when Drizzle wrapped it in a cause. */
function isUniqueViolation(error: unknown): boolean {
  for (let e = error, depth = 0; e instanceof Error && depth < 5; e = e.cause, depth++) {
    if ((e as { code?: unknown }).code === "23505") return true;
  }
  return false;
}

/**
 * Stores that the user passed the safety test, idempotently: `id` comes from the app and is the
 * same on every resend. Under a lock per user, in one transaction:
 *
 * 1. A clearance with this `id` exists: `existing` for the same user (changes nothing),
 *    `id_in_use` for another user.
 * 2. Inserts it with `season = seasonOf(passedAt)` and `received_at = now`: `created`.
 *
 * The caller checks the answers, the version and `passedAt` first. An insert that meets a row
 * another transaction committed meanwhile (the same `id` from another user) is caught, and the
 * steps run once more in a new transaction. No audit entry: it is the person's own registration.
 */
export async function recordSafetyClearance(
  db: Db,
  input: { id: string; userId: string; testVersion: number; passedAt: Date; now: Date },
): Promise<RecordSafetyClearanceResult> {
  try {
    return await tryRecordSafetyClearance(db, input);
  } catch (error) {
    if (!isUniqueViolation(error)) throw error;
    return tryRecordSafetyClearance(db, input);
  }
}

function tryRecordSafetyClearance(
  db: Db,
  input: { id: string; userId: string; testVersion: number; passedAt: Date; now: Date },
): Promise<RecordSafetyClearanceResult> {
  return db.transaction(async (tx): Promise<RecordSafetyClearanceResult> => {
    await lockSafetyClearancesOfUser(tx, input.userId);

    const [stored] = await tx
      .select(columns)
      .from(safetyClearances)
      .where(eq(safetyClearances.id, input.id));
    if (stored) {
      if (stored.userId !== input.userId) return { outcome: "id_in_use" };
      return { outcome: "existing", clearance: stored };
    }

    const [created] = await tx
      .insert(safetyClearances)
      .values({
        id: input.id,
        userId: input.userId,
        season: seasonOf(input.passedAt),
        testVersion: input.testVersion,
        passedAt: input.passedAt,
        receivedAt: input.now,
      })
      .returning(columns);
    return { outcome: "created", clearance: created! };
  });
}

/** Holds a lock on the safety clearances of one user until the transaction ends. */
async function lockSafetyClearancesOfUser(tx: DbTransaction, userId: string): Promise<void> {
  await tx.execute(sql`select pg_advisory_xact_lock(${LOCK_CLASS}, hashtext(${userId}))`);
}

/**
 * The user's newest clearance of the season (by `passedAt`) whose version is at least
 * `SAFETY_TEST.minimumVersion`, or null.
 */
export async function currentSafetyClearance(
  db: Db,
  input: { userId: string; season: number },
): Promise<{ season: number; passedAt: Date } | null> {
  const [row] = await db
    .select({ season: safetyClearances.season, passedAt: safetyClearances.passedAt })
    .from(safetyClearances)
    .where(
      and(
        eq(safetyClearances.userId, input.userId),
        eq(safetyClearances.season, input.season),
        gte(safetyClearances.testVersion, SAFETY_TEST.minimumVersion),
      ),
    )
    .orderBy(desc(safetyClearances.passedAt), desc(safetyClearances.id))
    .limit(1);
  return row ?? null;
}
