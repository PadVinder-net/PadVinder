import { sql } from "drizzle-orm";
import type { Db } from "../client";

// Queries on PostgreSQL's system catalogs and Drizzle's migration table, which have no Drizzle
// schema.

export type DatabaseLocale = { name: string; encoding: string; collate: string; ctype: string };

/** The current database's name, encoding and locale, from `pg_database`. */
export async function currentDatabaseLocale(db: Db): Promise<DatabaseLocale | undefined> {
  const { rows } = await db.execute<DatabaseLocale>(
    sql`select datname as name, pg_encoding_to_char(encoding) as encoding,
               datcollate as collate, datctype as ctype
          from pg_database where datname = current_database()`,
  );
  return rows[0];
}

/** `current_setting('server_version')`, such as "18.1 (Debian 18.1-1.pgdg12+2)". */
export async function serverVersion(db: Db): Promise<string | undefined> {
  const { rows } = await db.execute<{ version: string }>(
    sql`select current_setting('server_version') as version`,
  );
  return rows[0]?.version;
}

/** Whether the extension is installed in the current database (`pg_extension`). */
export async function hasExtension(db: Db, name: string): Promise<boolean> {
  const { rows } = await db.execute<{ present: boolean }>(
    sql`select exists (select 1 from pg_extension where extname = ${name}) as present`,
  );
  return rows[0]?.present ?? false;
}

/** `postgis_lib_version()`; call only when PostGIS is installed. */
export async function postgisLibVersion(db: Db): Promise<string | undefined> {
  const { rows } = await db.execute<{ version: string }>(
    sql`select postgis_lib_version() as version`,
  );
  return rows[0]?.version;
}

/**
 * The last migration in `drizzle.__drizzle_migrations`; `createdAt` is the migration's own
 * timestamp in milliseconds as text, not the time it was applied.
 */
export async function latestDrizzleMigration(
  db: Db,
): Promise<{ name: string; createdAt: string } | undefined> {
  const { rows } = await db.execute<{ name: string; created_at: string }>(
    sql`select name, created_at from drizzle.__drizzle_migrations order by id desc limit 1`,
  );
  const row = rows[0];
  return row ? { name: row.name, createdAt: row.created_at } : undefined;
}

/** How many connections to the current database wait on a lock (`pg_stat_activity`). */
export async function lockWaitCount(db: Db): Promise<number> {
  const { rows } = await db.execute<{ n: number }>(
    sql`select count(*)::int as n from pg_stat_activity
          where datname = current_database() and wait_event_type = 'Lock'`,
  );
  return rows[0]!.n;
}

/** Whether a schema exists (`pg_namespace`). */
export async function schemaExists(db: Db, name: string): Promise<boolean> {
  const { rows } = await db.execute<{ exists: boolean }>(
    sql`select exists (select 1 from pg_namespace where nspname = ${name}) as "exists"`,
  );
  return rows[0]!.exists;
}

/** Whether a table or other relation exists, by its name with an optional schema (`to_regclass`). */
export async function relationExists(db: Db, name: string): Promise<boolean> {
  const { rows } = await db.execute<{ found: string | null }>(
    sql`select to_regclass(${name})::text as found`,
  );
  return rows[0]?.found != null;
}

/** The default of `column` in each of `tables` (`information_schema.columns`), in no set order. */
export async function columnDefaults(
  db: Db,
  tables: readonly string[],
  column: string,
): Promise<(string | null)[]> {
  const { rows } = await db.execute<{ column_default: string | null }>(
    sql`select column_default from information_schema.columns
          where table_name in ${[...tables]} and column_name = ${column}`,
  );
  return rows.map((row) => row.column_default);
}

/** `current_setting(name)` for this connection. */
export async function currentSetting(db: Db, name: string): Promise<string | undefined> {
  const { rows } = await db.execute<{ value: string }>(
    sql`select current_setting(${name}) as value`,
  );
  return rows[0]?.value;
}

/** The process ID of the server process serving this connection (`pg_backend_pid()`). */
export async function backendPid(db: Db): Promise<number> {
  const { rows } = await db.execute<{ pid: number }>(sql`select pg_backend_pid() as pid`);
  return rows[0]!.pid;
}

/** Ends the server process `pid` (`pg_terminate_backend`), as a lost connection would. */
export async function terminateBackend(db: Db, pid: number): Promise<void> {
  await db.execute(sql`select pg_terminate_backend(${pid})`);
}

/** The server's major version, such as 18, from `current_setting('server_version_num')`. */
export async function serverMajorVersion(db: Db): Promise<number> {
  const { rows } = await db.execute<{ major: number }>(
    sql`select (current_setting('server_version_num')::int / 10000) as major`,
  );
  return rows[0]!.major;
}
