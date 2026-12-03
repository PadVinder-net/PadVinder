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

/** `row_number() over (partition by … order by …)`: 1 for the first row of each partition. */
export function rowNumber(window: {
  partitionBy: readonly SQLWrapper[];
  orderBy: readonly SQLWrapper[];
}): SQL<number> {
  return sql<number>`row_number() over (partition by ${sql.join([...window.partitionBy], sql`, `)} order by ${sql.join([...window.orderBy], sql`, `)})`.mapWith(
    Number,
  );
}

/** `max(value) filter (where condition)`; `T` is the result type the caller knows. */
export function maxWhere<T = unknown>(value: SQLWrapper, condition: SQLWrapper): SQL<T> {
  return sql<T>`max(${value}) filter (where ${condition})`;
}

/** `array_agg(value order by …) filter (where condition)`; `T` is the result type the caller knows. */
export function arrayAggWhere<T = unknown>(
  value: SQLWrapper,
  orderBy: readonly SQLWrapper[],
  condition: SQLWrapper,
): SQL<T> {
  return sql<T>`array_agg(${value} order by ${sql.join([...orderBy], sql`, `)}) filter (where ${condition})`;
}
