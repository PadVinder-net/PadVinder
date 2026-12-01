import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  customType,
  doublePrecision,
  geometry,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { drainImportStatusSchema, FAR_FROM_STREET_M } from "@padvinder/contracts";
import { users } from "./auth";
import { organizations } from "./organizations";

// Drains (glossary: put) are scoped by organization and identified by `municipal_id`, the number
// the municipality gives them, never by their coordinates. `original_x`, `original_y` and
// `original_srid` hold what the file said, untouched; `location` is that point converted to WGS84
// by PostGIS. An import (`drain_imports`) is uploaded, shown as an overview and only then applied;
// until it is applied nothing changes in `drains`.

const id = () =>
  uuid("id")
    .default(sql`uuidv7()`)
    .primaryKey();
const timestamptz = (name: string) => timestamp(name, { withTimezone: true, mode: "date" });
const createdAt = () => timestamptz("created_at").notNull().defaultNow();
const updatedAt = () => timestamptz("updated_at").notNull().defaultNow();
const point = (name: string) => geometry(name, { type: "point", mode: "xy", srid: 4326 });

const bytea = customType<{ data: Buffer; driverData: Buffer }>({ dataType: () => "bytea" });

export const drainImportStatuses = drainImportStatusSchema.options;
export const drainImportChanges = ["new", "changed", "unchanged", "missing"] as const;

const inList = (values: readonly string[]) => sql.raw(values.map((v) => `'${v}'`).join(", "));

export const drainImports = pgTable(
  "drain_imports",
  {
    id: id(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id),
    createdBy: uuid("created_by")
      .notNull()
      .references(() => users.id),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    fileName: text("file_name").notNull(),
    // Null once the import is discarded or expired; an applied import keeps its file.
    fileGzip: bytea("file_gzip"),
    // The log lines of the run that failed the import (gzipped JSON lines), only while it is
    // `failed`: retrying, discarding and expiring clear it. Never in an API answer.
    errorLogGzip: bytea("error_log_gzip"),
    fileSizeBytes: integer("file_size_bytes").notNull(),
    srid: integer("srid").notNull(),
    sridSource: text("srid_source").notNull(),
    status: text("status").notNull().default("preparing"),
    rowCount: integer("row_count").notNull(),
    streetsReadyAt: timestamptz("streets_ready_at"),
    readyAt: timestamptz("ready_at"),
    failedAt: timestamptz("failed_at"),
    appliedAt: timestamptz("applied_at"),
    appliedBy: uuid("applied_by").references(() => users.id),
    newCount: integer("new_count"),
    changedCount: integer("changed_count"),
    unchangedCount: integer("unchanged_count"),
    missingCount: integer("missing_count"),
    farFromStreetCount: integer("far_from_street_count"),
    overviewDrainsStamp: text("overview_drains_stamp"),
  },
  (table) => [
    check("drain_imports_srid_source_check", sql`${table.sridSource} in ('file', 'form')`),
    check("drain_imports_status_check", sql`${table.status} in (${inList(drainImportStatuses)})`),
    index("drain_imports_organization_created_idx").on(table.organizationId, table.createdAt),
    index("drain_imports_status_idx").on(table.status),
  ],
);

export const drains = pgTable(
  "drains",
  {
    id: id(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id),
    municipalId: text("municipal_id").notNull(),
    location: point("location").notNull(),
    originalX: doublePrecision("original_x").notNull(),
    originalY: doublePrecision("original_y").notNull(),
    originalSrid: integer("original_srid").notNull(),
    type: text("type"),
    street: text("street"),
    houseNumber: text("house_number"),
    distanceToStreetM: doublePrecision("distance_to_street_m"),
    // Above `FAR_FROM_STREET_M` (15 m), or unknown.
    farFromStreet: boolean("far_from_street")
      .notNull()
      .generatedAlwaysAs(
        sql`distance_to_street_m is null or distance_to_street_m > ${sql.raw(String(FAR_FROM_STREET_M))}`,
      ),
    createdByImportId: uuid("created_by_import_id")
      .notNull()
      .references(() => drainImports.id),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [
    uniqueIndex("drains_municipal_id_key").on(table.organizationId, table.municipalId),
    index("drains_organization_order_idx").on(
      table.organizationId,
      sql`${table.municipalId} collate natural_order`,
      table.id,
    ),
    index("drains_location_idx").using("gist", table.location),
  ],
);

export const drainImportRows = pgTable(
  "drain_import_rows",
  {
    id: id(),
    drainImportId: uuid("drain_import_id")
      .notNull()
      .references(() => drainImports.id, { onDelete: "cascade" }),
    // Null for a missing row (a drain the file no longer has).
    featureIndex: integer("feature_index"),
    municipalId: text("municipal_id").notNull(),
    type: text("type"),
    // The type the drain had when the overview was made (null for a new row).
    typeFrom: text("type_from"),
    originalX: doublePrecision("original_x"),
    originalY: doublePrecision("original_y"),
    // The file's point, converted; for a missing row the stored one.
    location: point("location").notNull(),
    drainId: uuid("drain_id").references(() => drains.id),
    change: text("change"),
    // Generated: the overview writes `type`, `type_from`, `drain_id` and `previous_location`.
    typeChanged: boolean("type_changed")
      .notNull()
      .generatedAlwaysAs(sql`drain_id is not null and type is distinct from type_from`),
    // The distance of a move, in meters; null when the point did not move.
    movedM: doublePrecision("moved_m").generatedAlwaysAs(
      sql`st_distance(previous_location::geography, location::geography)`,
    ),
    // The stored drain's point, set only for a move (identical originals are not measured, and a
    // distance under `MOVE_THRESHOLD_M` is not a move).
    previousLocation: point("previous_location"),
    street: text("street"),
    houseNumber: text("house_number"),
    distanceToStreetM: doublePrecision("distance_to_street_m"),
    // The warning is only for what the import brings, new and moved rows. A generated column
    // cannot read another one, so it reads `previous_location`, not `moved_m`.
    farFromStreet: boolean("far_from_street")
      .notNull()
      .generatedAlwaysAs(
        sql`(coalesce(change = 'new', false) or previous_location is not null) and (distance_to_street_m is null or distance_to_street_m > ${sql.raw(String(FAR_FROM_STREET_M))})`,
      ),
    // Transects the drain is no longer along after this import: `[{ transectId, name }]`.
    noLongerAlong: jsonb("no_longer_along")
      .$type<{ transectId: string; name: string }[]>()
      .notNull()
      .default([]),
  },
  (table) => [
    check(
      "drain_import_rows_change_check",
      sql`${table.change} is null or ${table.change} in (${inList(drainImportChanges)})`,
    ),
    uniqueIndex("drain_import_rows_municipal_id_key").on(table.drainImportId, table.municipalId),
    index("drain_import_rows_order_idx").on(
      table.drainImportId,
      sql`${table.municipalId} collate natural_order`,
      table.id,
    ),
  ],
);

// Corrections keep history: what an import changed on a drain, before and after.
export const drainRevisions = pgTable(
  "drain_revisions",
  {
    id: id(),
    drainId: uuid("drain_id")
      .notNull()
      .references(() => drains.id),
    drainImportId: uuid("drain_import_id")
      .notNull()
      .references(() => drainImports.id),
    before: jsonb("before").notNull(),
    after: jsonb("after").notNull(),
    createdAt: createdAt(),
  },
  (table) => [index("drain_revisions_drain_idx").on(table.drainId)],
);
