import { sql } from "drizzle-orm";
import type { PgTable } from "drizzle-orm/pg-core";
import type { Db } from "../client";

// Statements only tests need: DDL and commands the query builder has no API for. Exported from
// `@padvinder/db/testing`, not from `@padvinder/db`.

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Empties the database: drops the schemas `drizzle` and `public` and makes `public` again, so a
 * test can migrate it from the start, or up to an older migration.
 */
export async function resetSchemas(db: Db): Promise<void> {
  await db.execute(sql`drop schema if exists drizzle cascade`);
  await db.execute(sql`drop schema public cascade`);
  await db.execute(sql`create schema public`);
}

/** `truncate <table>`. */
export async function truncateTable(db: Db, table: PgTable): Promise<void> {
  await db.execute(sql`truncate ${table}`);
}

/**
 * Adds a trigger that refuses to mark this one user deleted, with the user's email address in its
 * error message. Returns a function that removes the trigger again.
 */
export async function refuseAccountDeletion(db: Db, userId: string): Promise<() => Promise<void>> {
  // DDL takes no parameters; the ID is checked, so it cannot change the statement.
  if (!UUID.test(userId)) throw new Error("refuseAccountDeletion needs a UUID");
  await db.execute(
    sql.raw(`create function refuse_deletion() returns trigger language plpgsql as $$
      begin raise exception 'refused for %', old.email; end $$;
      create trigger refuse_deletion before update on users for each row
      when (old.id = '${userId}' and new.deleted_at is not null) execute function refuse_deletion();`),
  );
  return async () => {
    await db.execute(
      sql.raw(`drop trigger refuse_deletion on users; drop function refuse_deletion();`),
    );
  };
}

/** The distance between two WGS84 points in meters, on `geography`. */
export async function metersBetween(
  db: Db,
  a: { longitude: number; latitude: number },
  b: { longitude: number; latitude: number },
): Promise<number> {
  const { rows } = await db.execute<{ d: number }>(sql`
    select st_distance(
      st_setsrid(st_makepoint(${a.longitude}, ${a.latitude}), 4326)::geography,
      st_setsrid(st_makepoint(${b.longitude}, ${b.latitude}), 4326)::geography) as d`);
  return Number(rows[0]!.d);
}
