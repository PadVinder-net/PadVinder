import { inArray } from "drizzle-orm";
import {
  boolean,
  check,
  doublePrecision,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { dutchOrder, lower, uuidv7 } from "../sql";
import { drains } from "./drains";
import { geoJsonLineString, geoJsonMultiPoint } from "./geometry";
import { organizations, workingGroups } from "./organizations";

// A transect (glossary: traject) belongs to one organization and one working group. Its drains are
// stored in `transect_drains`, never computed when they are shown, and written only when the
// transect is saved. `kind` is fixed after creation: `drain` (a drain route) or `regular`.
// Nothing is deleted: a transect is switched off with `active`.

export const transectKinds = ["drain", "regular"] as const;

const timestamptz = (name: string) => timestamp(name, { withTimezone: true, mode: "date" });

export const transects = pgTable(
  "transects",
  {
    id: uuid("id").default(uuidv7()).primaryKey(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id),
    workingGroupId: uuid("working_group_id")
      .notNull()
      .references(() => workingGroups.id),
    kind: text("kind").notNull(),
    name: text("name").notNull(),
    line: geoJsonLineString("line").notNull(),
    waypoints: geoJsonMultiPoint("waypoints").notNull(),
    lengthM: doublePrecision("length_m").notNull(),
    streetRuns: jsonb("street_runs").notNull().default([]),
    color: text("color").notNull(),
    active: boolean("active").notNull().default(true),
    createdAt: timestamptz("created_at").notNull().defaultNow(),
    updatedAt: timestamptz("updated_at").notNull().defaultNow(),
  },
  (table) => [
    check("transects_kind_check", inArray(table.kind, ["drain", "regular"])),
    uniqueIndex("transects_name_key").on(table.workingGroupId, lower(table.name)),
    index("transects_organization_name_idx").on(
      table.organizationId,
      dutchOrder(table.name),
      table.id,
    ),
    index("transects_line_idx").using("gist", table.line),
  ],
);

// The drains along a transect, in walking order (`position`, 1..n in walking order).
export const transectDrains = pgTable(
  "transect_drains",
  {
    transectId: uuid("transect_id")
      .notNull()
      .references(() => transects.id, { onDelete: "cascade" }),
    drainId: uuid("drain_id")
      .notNull()
      .references(() => drains.id),
    position: integer("position").notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.transectId, table.drainId] }),
    uniqueIndex("transect_drains_position_key").on(table.transectId, table.position),
    index("transect_drains_drain_idx").on(table.drainId),
  ],
);
