import { sql } from "drizzle-orm";
import type { Db, DbTransaction } from "../client";

/**
 * Takes a transaction-level advisory lock: `pg_advisory_xact_lock(namespace)`, or with a `key`
 * `pg_advisory_xact_lock(namespace, hashtext(key))`. Released when the transaction ends.
 */
export async function advisoryXactLock(
  tx: DbTransaction | Db,
  namespace: number,
  key?: string,
): Promise<void> {
  await tx.execute(
    key === undefined
      ? sql`select pg_advisory_xact_lock(${namespace})`
      : sql`select pg_advisory_xact_lock(${namespace}, hashtext(${key}))`,
  );
}
