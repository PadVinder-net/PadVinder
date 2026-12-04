import { sql, type SQL, type SQLWrapper } from "drizzle-orm";

/** The value in Dutch alphabetical order (ICU collation `nl-NL-x-icu`), for `orderBy` and comparisons. */
export function dutchOrder(value: SQLWrapper): SQL {
  return sql`${value} collate "nl-NL-x-icu"`;
}

/** The value in natural order (`collate natural_order`: "VBS-2" before "VBS-10"). */
export function naturalOrder(value: SQLWrapper): SQL {
  return sql`${value} collate natural_order`;
}

/** `lower(value)`, for case-insensitive unique indexes. */
export function lower(value: SQLWrapper): SQL<string> {
  return sql<string>`lower(${value})`;
}
