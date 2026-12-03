import { sql } from "drizzle-orm";
import {
  check,
  doublePrecision,
  geometry,
  index,
  integer,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { users } from "./auth";
import { drains } from "./drains";
import { organizations } from "./organizations";
import { species } from "./species";
import { transects } from "./transects";

// Field writes of slice 4: a safety clearance, a round and a drain check. Their `id` has NO
// default: the app makes the UUIDv7 once and resends it on every retry (see `membership_requests`).
// The time of the action comes from the phone; `received_at` is the server's clock.

const timestamptz = (name: string) => timestamp(name, { withTimezone: true, mode: "date" });

export const safetyClearances = pgTable(
  "safety_clearances",
  {
    id: uuid("id").primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id),
    season: integer("season").notNull(),
    testVersion: integer("test_version").notNull(),
    passedAt: timestamptz("passed_at").notNull(),
    receivedAt: timestamptz("received_at").notNull().defaultNow(),
  },
  (table) => [index("safety_clearances_user_season_idx").on(table.userId, table.season)],
);

// Walking one transect once. Running while `ended_at` is null; one running round per user.
export const rounds = pgTable(
  "rounds",
  {
    id: uuid("id").primaryKey(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id),
    transectId: uuid("transect_id")
      .notNull()
      .references(() => transects.id),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id),
    startedAt: timestamptz("started_at").notNull(),
    endedAt: timestamptz("ended_at"),
    endedBy: text("ended_by"),
    lastActivityAt: timestamptz("last_activity_at").notNull(),
    receivedAt: timestamptz("received_at").notNull().defaultNow(),
  },
  (table) => [
    check("rounds_ended_by_check", sql`${table.endedBy} in ('person', 'system')`),
    check("rounds_ended_pair_check", sql`(${table.endedAt} is null) = (${table.endedBy} is null)`),
    uniqueIndex("rounds_one_running_key")
      .on(table.userId)
      .where(sql`${table.endedAt} is null`),
    index("rounds_transect_running_idx")
      .on(table.transectId)
      .where(sql`${table.endedAt} is null`),
    index("rounds_last_activity_running_idx")
      .on(table.lastActivityAt)
      .where(sql`${table.endedAt} is null`),
  ],
);

// Looking into one drain once. `updated_at` equals `received_at` until a change.
export const drainChecks = pgTable(
  "drain_checks",
  {
    id: uuid("id").primaryKey(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id),
    drainId: uuid("drain_id")
      .notNull()
      .references(() => drains.id),
    roundId: uuid("round_id").references(() => rounds.id),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id),
    observedAt: timestamptz("observed_at").notNull(),
    receivedAt: timestamptz("received_at").notNull().defaultNow(),
    outcome: text("outcome").notNull(),
    failureReason: text("failure_reason"),
    failureText: text("failure_text"),
    note: text("note"),
    location: geometry("location", { type: "point", mode: "xy", srid: 4326 }),
    locationAccuracyM: doublePrecision("location_accuracy_m"),
    updatedAt: timestamptz("updated_at").notNull().defaultNow(),
    deletedAt: timestamptz("deleted_at"),
    deletedBy: uuid("deleted_by").references(() => users.id),
  },
  (table) => [
    check("drain_checks_outcome_check", sql`${table.outcome} in ('animals', 'empty', 'failed')`),
    check(
      "drain_checks_failure_reason_check",
      sql`(${table.outcome} = 'failed') = (${table.failureReason} is not null) and (${table.failureReason} is null or ${table.failureReason} in ('car_on_drain', 'grate_stuck', 'traffic', 'water_or_leaves', 'other'))`,
    ),
    check(
      "drain_checks_failure_text_check",
      sql`(${table.failureReason} is not distinct from 'other') = (${table.failureText} is not null)`,
    ),
    check(
      "drain_checks_deleted_pair_check",
      sql`(${table.deletedAt} is null) = (${table.deletedBy} is null)`,
    ),
    index("drain_checks_drain_idx")
      .on(table.drainId, sql`${table.observedAt} desc`, sql`${table.id} desc`)
      .where(sql`${table.deletedAt} is null`),
    index("drain_checks_round_idx").on(table.roundId),
    index("drain_checks_organization_observed_idx").on(table.organizationId, table.observedAt),
  ],
);

// The animals of one check. The server makes the `id`: a part of the check, not a field write.
export const drainCheckAnimals = pgTable(
  "drain_check_animals",
  {
    id: uuid("id")
      .default(sql`uuidv7()`)
      .primaryKey(),
    drainCheckId: uuid("drain_check_id")
      .notNull()
      .references(() => drainChecks.id, { onDelete: "cascade" }),
    kind: text("kind").notNull(),
    speciesId: uuid("species_id").references(() => species.id),
    otherName: text("other_name"),
    condition: text("condition").notNull(),
    count: integer("count").notNull(),
  },
  (table) => [
    check("drain_check_animals_kind_check", sql`${table.kind} in ('species', 'unknown', 'other')`),
    check("drain_check_animals_condition_check", sql`${table.condition} in ('alive', 'dead')`),
    check("drain_check_animals_count_check", sql`${table.count} >= 1`),
    check(
      "drain_check_animals_species_check",
      sql`(${table.kind} = 'species') = (${table.speciesId} is not null)`,
    ),
    check(
      "drain_check_animals_other_name_check",
      sql`(${table.kind} = 'other') = (${table.otherName} is not null)`,
    ),
    index("drain_check_animals_check_idx").on(table.drainCheckId),
  ],
);
