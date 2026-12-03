import { sql, type SQL, type SQLWrapper } from "drizzle-orm";

// Plain SQL expressions that Drizzle has no operator for.

/** `true`: the condition of a `left join lateral … on true`. */
export function always(): SQL<boolean> {
  return sql<boolean>`true`;
}

/** `coalesce(a, b, …)`: the first value that is not null. */
export function coalesce<T = unknown>(...values: SQLWrapper[]): SQL<T> {
  return sql<T>`coalesce(${sql.join(values, sql`, `)})`;
}

/** `a is distinct from b`: unequal, with null equal to null and unequal to every value. */
export function isDistinctFrom(a: SQLWrapper, b: SQLWrapper): SQL<boolean> {
  return sql<boolean>`${a} is distinct from ${b}`;
}

/** `case when condition then value else otherwise end`; without `otherwise` the else is null. */
export function caseWhen<T = unknown>(
  condition: SQLWrapper,
  value: SQLWrapper,
  otherwise?: SQLWrapper,
): SQL<T> {
  return otherwise === undefined
    ? sql<T>`case when ${condition} then ${value} end`
    : sql<T>`case when ${condition} then ${value} else ${otherwise} end`;
}

/** `starts_with(value, prefix)`: whether the text begins with `prefix`, taken literally. */
export function startsWith(value: SQLWrapper, prefix: string): SQL<boolean> {
  return sql<boolean>`starts_with(${value}, ${prefix})`;
}

/** `array(subquery)::text[]`: the one column of a subquery as a text array (empty for no rows). */
export function textArray(subquery: SQLWrapper): SQL<string[]> {
  return sql<string[]>`array(${subquery})::text[]`;
}

/** `'{}'::text[]`: an empty text array. */
export function emptyTextArray(): SQL<string[]> {
  return sql<string[]>`'{}'::text[]`;
}

/**
 * A subquery's aliased field (`"s"."alias"`) as plain SQL, for `set` in `update … from`: Drizzle's
 * `set` takes a column or SQL, not a `SQL.Aliased`.
 */
export function fieldOf<T>(field: SQL.Aliased<T>): SQL<T> {
  return sql<T>`${field}`;
}
