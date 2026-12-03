import {
  DRAIN_DUE_DAYS,
  drainStatusFor,
  FAILED_ATTEMPTS_FLAG,
  seasonBounds,
  type DrainCheckOutcome,
  type DrainCheckStatus,
  type FailureReason,
} from "@padvinder/contracts";
import {
  and,
  count,
  desc,
  eq,
  gt,
  gte,
  inArray,
  isNull,
  lt,
  lte,
  notExists,
  sql,
  type SQL,
  type SQLWrapper,
} from "drizzle-orm";
import { QueryBuilder } from "drizzle-orm/pg-core";
import type { Db, DbTransaction } from "./client";
import { drainChecks, drains } from "./schema";

/** What the check status of one drain is derived from. Removed checks are left out. */
export type DrainCheckStats = {
  /** The newest check with outcome `animals` or `empty`. */
  lastCheckedAt: Date | null;
  /** The newest check of any outcome, failed ones included. */
  lastAttempt: {
    observedAt: Date;
    outcome: DrainCheckOutcome;
    failureReason: FailureReason | null;
  } | null;
  /** The outcomes of the three newest checks, newest first (fewer when there are fewer). */
  lastThreeOutcomes: DrainCheckOutcome[];
  /** The checks of any outcome with `observed_at` in the season. */
  seasonCheckCount: number;
};

/**
 * The check statistics of every drain of these organizations that has a check, in one query, by
 * drain ID. A drain without a (not removed) check is not in the map. "Newest" is by
 * `observed_at desc, id desc`. With `drainIds` only those drains are read.
 */
export async function drainCheckStats(
  db: Db | DbTransaction,
  input: { organizationIds: string[]; season: number; drainIds?: string[] },
): Promise<Map<string, DrainCheckStats>> {
  if (input.organizationIds.length === 0 || input.drainIds?.length === 0) return new Map();
  const { start, end } = seasonBounds(input.season);
  const ranked = db.$with("ranked").as(
    db
      .select({
        drainId: drainChecks.drainId,
        observedAt: drainChecks.observedAt,
        outcome: drainChecks.outcome,
        failureReason: drainChecks.failureReason,
        // A window function has no Drizzle operator.
        n: sql<number>`row_number() over (partition by ${drainChecks.drainId} order by ${drainChecks.observedAt} desc, ${drainChecks.id} desc)`.as(
          "n",
        ),
      })
      .from(drainChecks)
      .where(
        and(
          inArray(drainChecks.organizationId, input.organizationIds),
          input.drainIds ? inArray(drainChecks.drainId, input.drainIds) : undefined,
          isNull(drainChecks.deletedAt),
        ),
      ),
  );
  const newest = eq(ranked.n, 1);
  // An aggregate with `filter` has no Drizzle operator; the conditions inside are Drizzle's.
  const rows = await db
    .with(ranked)
    .select({
      drainId: ranked.drainId,
      lastCheckedAt:
        sql`max(${ranked.observedAt}) filter (where ${inArray(ranked.outcome, ["animals", "empty"])})`.mapWith(
          drainChecks.observedAt,
        ),
      lastAttemptAt: sql`max(${ranked.observedAt}) filter (where ${newest})`.mapWith(
        drainChecks.observedAt,
      ),
      lastAttemptOutcome: sql<DrainCheckOutcome>`max(${ranked.outcome}) filter (where ${newest})`,
      lastAttemptFailureReason: sql<FailureReason | null>`max(${ranked.failureReason}) filter (where ${newest})`,
      lastThreeOutcomes: sql<
        DrainCheckOutcome[]
      >`array_agg(${ranked.outcome} order by ${ranked.n}) filter (where ${lte(ranked.n, FAILED_ATTEMPTS_FLAG)})`,
      seasonCheckCount:
        sql`count(*) filter (where ${and(gte(ranked.observedAt, start), lt(ranked.observedAt, end))})`.mapWith(
          Number,
        ),
    })
    .from(ranked)
    .groupBy(ranked.drainId);
  return new Map(
    rows.map((row) => [
      row.drainId,
      {
        lastCheckedAt: row.lastCheckedAt,
        lastAttempt: {
          observedAt: row.lastAttemptAt,
          outcome: row.lastAttemptOutcome,
          failureReason: row.lastAttemptFailureReason,
        },
        lastThreeOutcomes: row.lastThreeOutcomes,
        seasonCheckCount: row.seasonCheckCount,
      },
    ]),
  );
}

/**
 * A drain's check status at `now`. `undefined` (no check) is due. "3x niet gelukt" when its
 * `FAILED_ATTEMPTS_FLAG` newest attempts all failed.
 */
export function toDrainCheckStatus(
  stats: DrainCheckStats | undefined,
  now: Date,
): DrainCheckStatus {
  const outcomes = stats?.lastThreeOutcomes ?? [];
  return {
    status: drainStatusFor(stats?.lastCheckedAt ?? null, now),
    lastCheckedAt: stats?.lastCheckedAt?.toISOString() ?? null,
    lastAttempt: stats?.lastAttempt
      ? {
          observedAt: stats.lastAttempt.observedAt.toISOString(),
          outcome: stats.lastAttempt.outcome,
          failureReason: stats.lastAttempt.failureReason,
        }
      : null,
    failedThreeTimes:
      outcomes.length === FAILED_ATTEMPTS_FLAG && outcomes.every((o) => o === "failed"),
  };
}

/**
 * A condition on `drains`: the drain is due at `now`, the same rule as
 * `drainStatusFor(...) === "due"`. No check with outcome `animals` or `empty` (removed ones left
 * out) on an Amsterdam date less than `DRAIN_DUE_DAYS` days before today's Amsterdam date.
 */
export function sqlDrainIsDue(now: Date): SQL {
  return notExists(
    new QueryBuilder()
      .select({ id: drainChecks.id })
      .from(drainChecks)
      .where(
        and(
          eq(drainChecks.drainId, drains.id),
          isNull(drainChecks.deletedAt),
          inArray(drainChecks.outcome, ["animals", "empty"]),
          gt(
            amsterdamDate(drainChecks.observedAt),
            sql`${amsterdamDate(sql`${now.toISOString()}::timestamptz`)} - ${DRAIN_DUE_DAYS}::int`,
          ),
        ),
      ),
  );
}

/**
 * A condition on `drains`: "3x niet gelukt", the same rule as `toDrainCheckStatus`'s
 * `failedThreeTimes`. The drain's `FAILED_ATTEMPTS_FLAG` newest checks (removed ones left out,
 * by `observed_at desc, id desc`) exist and all failed.
 */
export function sqlDrainFailedThreeTimes(): SQL {
  const newest = new QueryBuilder()
    .select({ outcome: drainChecks.outcome })
    .from(drainChecks)
    .where(and(eq(drainChecks.drainId, drains.id), isNull(drainChecks.deletedAt)))
    .orderBy(desc(drainChecks.observedAt), desc(drainChecks.id))
    .limit(FAILED_ATTEMPTS_FLAG)
    .as("newest");
  const failedAmongNewest = new QueryBuilder()
    .select({ n: count() })
    .from(newest)
    .where(eq(newest.outcome, "failed"));
  return eq(failedAmongNewest, FAILED_ATTEMPTS_FLAG);
}

/** The Amsterdam calendar date of a moment. A time zone conversion has no Drizzle operator. */
const amsterdamDate = (moment: SQLWrapper): SQL =>
  sql`(${moment} at time zone 'Europe/Amsterdam')::date`;
