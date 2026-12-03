import { sql } from "drizzle-orm";
import type { DbTransaction } from "../client";

/** `pg_notify(channel, payload)`; PostgreSQL delivers it when the transaction commits. */
export async function pgNotify(tx: DbTransaction, channel: string, payload: string): Promise<void> {
  await tx.execute(sql`select pg_notify(${channel}, ${payload})`);
}
