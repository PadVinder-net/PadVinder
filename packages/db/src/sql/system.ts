import { sql, type SQL } from "drizzle-orm";
import type { Db, DbTransaction } from "../client";

/** Runs `select 1`: whether the database answers. */
export async function ping(db: Db): Promise<void> {
  await db.execute(sql`select 1`);
}

/**
 * Runs `select value` without a table, for a value only PostgreSQL computes (a PostGIS measure).
 * Answers the driver's value, without the fragment's `mapWith`.
 */
export async function selectValue(db: Db | DbTransaction, value: SQL): Promise<unknown> {
  const result = await db.execute<{ value: unknown }>(sql`select ${value} as value`);
  return result.rows[0]!.value;
}
