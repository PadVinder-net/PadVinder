import { inArray, sql, type AnyColumn, type SQL } from "drizzle-orm";

// Expressions of generated columns and check constraints in the schema. Their text is what the
// migrations hold, so it must stay exactly the same, or Drizzle Kit makes a new migration. A
// generated column cannot use its own table's columns yet, so those helpers name the columns.

/** `column is null or column in ('a', 'b')`, for a check constraint on an optional choice. */
export function nullOrIn(column: AnyColumn, values: readonly string[]): SQL {
  return sql`${column} is null or ${inArray(column, [...values])}`;
}

/** `drains.far_from_street`: no distance to a street, or more than `limitM` meters. */
export function drainFarFromStreet(limitM: number): SQL {
  return sql`distance_to_street_m is null or distance_to_street_m > ${sql.raw(String(limitM))}`;
}

/** `drain_import_rows.type_changed`: a known drain whose type differs from the stored one. */
export function importRowTypeChanged(): SQL {
  return sql`drain_id is not null and type is distinct from type_from`;
}

/** `drain_import_rows.moved_m`: meters between the stored point and the file's point. */
export function importRowMovedM(): SQL {
  return sql`st_distance(previous_location::geography, location::geography)`;
}

/** `drain_import_rows.far_from_street`: a new or moved row far from every street (`limitM`). */
export function importRowFarFromStreet(limitM: number): SQL {
  return sql`(coalesce(change = 'new', false) or previous_location is not null) and (${drainFarFromStreet(limitM)})`;
}
