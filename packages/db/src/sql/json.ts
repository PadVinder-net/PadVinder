import { sql, type SQL, type SQLWrapper } from "drizzle-orm";

/** `value ->> 'key'`: one field of a JSON object as text. */
export function jsonText(value: SQLWrapper, key: string): SQL<string | null> {
  return sql<string | null>`${value} ->> ${key}`;
}

/** `jsonb_build_object('key', value, …)`. Keys are code constants (letters, digits, `_`). */
export function jsonbObject<T = unknown>(fields: Record<string, SQLWrapper>): SQL<T> {
  const pairs = Object.entries(fields).map(([key, value]) => {
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(key)) throw new Error(`Invalid JSON key: ${key}`);
    return sql`${sql.raw(`'${key}'`)}, ${value}`;
  });
  return sql<T>`jsonb_build_object(${sql.join(pairs, sql`, `)})`;
}

/** `jsonb_agg(value order by …)`: the group's values as a JSON array; null for no rows. */
export function jsonbAgg<T = unknown>(value: SQLWrapper, orderBy: readonly SQLWrapper[]): SQL<T[]> {
  return sql<T[]>`jsonb_agg(${value} order by ${sql.join([...orderBy], sql`, `)})`;
}

/** `'{}'::jsonb`: an empty JSON object. */
export function emptyJsonbObject(): SQL<Record<string, never>> {
  return sql<Record<string, never>>`'{}'::jsonb`;
}

/** `(a) || (b)`: two JSON objects merged, the keys of `b` winning. */
export function jsonbMerge<T = unknown>(a: SQLWrapper, b: SQLWrapper): SQL<T> {
  return sql<T>`(${a}) || (${b})`;
}

/** `'[]'::jsonb`: an empty JSON array. */
export function emptyJsonbArray(): SQL<never[]> {
  return sql<never[]>`'[]'::jsonb`;
}
