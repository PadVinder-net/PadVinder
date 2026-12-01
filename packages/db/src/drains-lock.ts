import { sql } from "drizzle-orm";
import type { Db, DbTransaction } from "./client";

/** First key of the advisory lock that serializes changes to one organization's drains. */
export const DRAINS_LOCK_NAMESPACE = 7_301_200;

/** Takes the organization's drains lock until the transaction ends. */
export async function lockOrganizationDrains(
  tx: DbTransaction,
  organizationId: string,
): Promise<void> {
  await tx.execute(
    sql`select pg_advisory_xact_lock(${DRAINS_LOCK_NAMESPACE}, hashtext(${organizationId}))`,
  );
}

/**
 * Says whether the organization's drains or transects changed:
 * `"{drains}:{moment}|{transect drains}:{moment}"`. The first part is the number of drains and their
 * newest `updated_at`; the second the number of `transect_drains` rows of the organization's
 * transects and the transects' newest `updated_at`; each moment with six decimals in UTC, empty for
 * none (`"0:|0:"`). Every insert raises a count and every update sets `updated_at`, so any change
 * gives another stamp. The transects count because an overview's `noLongerAlong` warnings depend on
 * their lines, drains and names. A stamp stored before the transect part existed never matches, so
 * such an import counts as outdated and is made again.
 */
export async function drainsStamp(tx: Db | DbTransaction, organizationId: string): Promise<string> {
  const result = await tx.execute<{ stamp: string }>(sql`
    select
      (select count(*)::text || ':' || coalesce(
        to_char(max(updated_at) at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US'), '')
       from drains where organization_id = ${organizationId})
      || '|' ||
      (select (select count(*) from transect_drains td
                 join transects t on t.id = td.transect_id
                where t.organization_id = ${organizationId})::text
         || ':' || coalesce(
           to_char(max(updated_at) at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US'), '')
       from transects where organization_id = ${organizationId}) as stamp
  `);
  return result.rows[0]!.stamp;
}

export async function organizationExists(
  db: Db | DbTransaction,
  organizationId: string,
): Promise<boolean> {
  const result = await db.execute<{ found: boolean }>(
    sql`select exists (select 1 from organizations where id = ${organizationId}) as found`,
  );
  return result.rows[0]!.found;
}
