import { sql, type SQL } from "drizzle-orm";

/** A server-made UUIDv7, as a column default: `.default(uuidv7())`. */
export function uuidv7(): SQL<string> {
  return sql<string>`uuidv7()`;
}

/** The transaction's start time (`now()`), for `set` and defaults. */
export function now(): SQL<Date> {
  return sql<Date>`now()`;
}
