import { sql, type AnyColumn, type SQL, type SQLWrapper } from "drizzle-orm";

/** `count(*) filter (where condition)` as an integer. */
export function countWhere(condition: SQLWrapper): SQL<number> {
  return sql<number>`count(*) filter (where ${condition})`.mapWith(Number);
}

/**
 * A row comparison `(a, b) > (c, d)` for keyset pagination: true when `left` sorts after `right`.
 * Both lists have the same length; wrap each value in its collation or cast as the order needs.
 */
export function rowAfter(left: readonly SQLWrapper[], right: readonly SQLWrapper[]): SQL<boolean> {
  return sql<boolean>`(${sql.join([...left], sql`, `)}) > (${sql.join([...right], sql`, `)})`;
}

/** The row comparison `(left) < (right)`, for lists sorted descending. */
export function rowBefore(left: readonly SQLWrapper[], right: readonly SQLWrapper[]): SQL<boolean> {
  return sql<boolean>`(${sql.join([...left], sql`, `)}) < (${sql.join([...right], sql`, `)})`;
}

/** A parameter cast to a PostgreSQL type, such as `cast(id, "uuid")` for a comparison with a uuid column. */
export function cast<T = unknown>(
  value: unknown,
  type: "uuid" | "timestamptz" | "float8" | "int" | "text" | "jsonb",
): SQL<T> {
  return sql<T>`${value}::${sql.raw(type)}`;
}

/** `excluded.<column>` in `onConflictDoUpdate`: the value the insert proposed. */
export function excluded<C extends AnyColumn>(column: C): SQL<C["_"]["data"]> {
  return sql<C["_"]["data"]>`excluded.${sql.identifier(column.name)}`;
}
