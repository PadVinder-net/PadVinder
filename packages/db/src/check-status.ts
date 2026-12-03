import {
  DRAIN_DUE_DAYS,
  drainStatusFor,
  FAILED_ATTEMPTS_FLAG,
  seasonBounds,
  type DrainCheckOutcome,
  type DrainCheckStatus,
  type FailureReason,
} from "@padvinder/contracts";
import { inArray, sql, type SQL } from "drizzle-orm";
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

type StatsRow = {
  drain_id: string;
  last_checked_at: Date | null;
  last_attempt_at: Date;
  last_attempt_outcome: string;
  last_attempt_failure_reason: string | null;
  last_three_outcomes: string[];
  season_check_count: number;
};

/**
 * The check statistics of every drain of these organizations that has a check, in one query, by
 * drain ID. A drain without a (not removed) check is not in the map. "Newest" is by
 * `observed_at desc, id desc`.
 */
export async function drainCheckStats(
  db: Db | DbTransaction,
  input: { organizationIds: string[]; season: number },
): Promise<Map<string, DrainCheckStats>> {
  if (input.organizationIds.length === 0) return new Map();
  const { start, end } = seasonBounds(input.season);
  const result = await db.execute<StatsRow>(sql`
    with ranked as (
      select drain_id, observed_at, outcome, failure_reason,
        row_number() over (partition by drain_id order by observed_at desc, id desc) as n
      from ${drainChecks}
      where ${inArray(drainChecks.organizationId, input.organizationIds)}
        and deleted_at is null
    )
    select drain_id,
      max(observed_at) filter (where outcome in ('animals', 'empty')) as last_checked_at,
      max(observed_at) filter (where n = 1) as last_attempt_at,
      max(outcome) filter (where n = 1) as last_attempt_outcome,
      max(failure_reason) filter (where n = 1) as last_attempt_failure_reason,
      array_agg(outcome order by n) filter (where n <= ${FAILED_ATTEMPTS_FLAG}) as last_three_outcomes,
      (count(*) filter (
        where observed_at >= ${start.toISOString()}::timestamptz
          and observed_at < ${end.toISOString()}::timestamptz
      ))::int as season_check_count
    from ranked
    group by drain_id
  `);
  return new Map(
    result.rows.map((row) => [
      row.drain_id,
      {
        lastCheckedAt: row.last_checked_at ? new Date(row.last_checked_at) : null,
        lastAttempt: {
          observedAt: new Date(row.last_attempt_at),
          outcome: row.last_attempt_outcome as DrainCheckOutcome,
          failureReason: row.last_attempt_failure_reason as FailureReason | null,
        },
        lastThreeOutcomes: row.last_three_outcomes as DrainCheckOutcome[],
        seasonCheckCount: Number(row.season_check_count),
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
  const today = sql`(${now.toISOString()}::timestamptz at time zone 'Europe/Amsterdam')::date`;
  return sql`not exists (
    select 1 from ${drainChecks}
    where ${drainChecks.drainId} = ${drains.id}
      and ${drainChecks.deletedAt} is null
      and ${drainChecks.outcome} in ('animals', 'empty')
      and (${drainChecks.observedAt} at time zone 'Europe/Amsterdam')::date > ${today} - ${DRAIN_DUE_DAYS}::int
  )`;
}
