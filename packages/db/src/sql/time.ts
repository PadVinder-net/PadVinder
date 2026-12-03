import { sql, type SQL, type SQLWrapper } from "drizzle-orm";

/**
 * A `timestamptz` as UTC text with six decimals, `2026-12-03T10:00:00.123456Z`, made by
 * PostgreSQL: the form of a cursor's moment, which a JavaScript `Date` (milliseconds) would cut.
 */
export function utcMicrosText(value: SQLWrapper): SQL<string> {
  return sql<string>`to_char(${value} at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`;
}

/**
 * `moment - make_interval(days => days)`, computed by PostgreSQL in the session's time zone, so a
 * day across a daylight saving change stays a calendar day.
 */
export function daysBefore(moment: Date, days: number): SQL<Date> {
  return sql<Date>`${moment.toISOString()}::timestamptz - make_interval(days => ${days}::int)`;
}

/** The calendar date of a moment in Europe/Amsterdam. */
export function amsterdamDate(moment: SQLWrapper): SQL<string> {
  return sql<string>`(${moment} at time zone 'Europe/Amsterdam')::date`;
}

/** The Amsterdam date `days` days before the Amsterdam date of `moment`. */
export function amsterdamDateDaysBefore(moment: Date, days: number): SQL<string> {
  return sql<string>`${amsterdamDate(sql`${moment.toISOString()}::timestamptz`)} - ${days}::int`;
}
