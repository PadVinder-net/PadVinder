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
 * Says whether the organization's drains changed: `"{count}:{moment}"`, the number of drains and
 * their newest `updated_at` with six decimals in UTC (`"0:"` for none). Every insert raises the
 * count and every update sets `updated_at`, so any change gives another stamp.
 */
export async function drainsStamp(tx: Db | DbTransaction, organizationId: string): Promise<string> {
  const result = await tx.execute<{ stamp: string }>(sql`
    select count(*)::text || ':' || coalesce(
      to_char(max(updated_at) at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US'), '') as stamp
    from drains where organization_id = ${organizationId}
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
