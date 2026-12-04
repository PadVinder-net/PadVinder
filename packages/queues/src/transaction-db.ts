import type { DbTransaction } from "@padvinder/db";
import { sql } from "drizzle-orm";
import { fromDrizzle } from "pg-boss";

/**
 * The caller's transaction as pg-boss's `db` option, so a job row commits or rolls back with the
 * change. pg-boss's Drizzle adapter needs the `sql` tag itself; this is the one file in this
 * package that may import it (`.oxlintrc.json`).
 */
export function transactionDb(tx: DbTransaction) {
  return fromDrizzle(tx, sql);
}
