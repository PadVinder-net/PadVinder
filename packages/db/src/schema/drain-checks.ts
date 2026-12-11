import { drainCheckOutcomeSchema, failureReasonSchema } from "@padvinder/contracts";
import { and, eq, gte, inArray, isNotNull, isNull, not, or, type SQL } from "drizzle-orm";
import {
  type AnyPgColumn,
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
import { uuidv7 } from "../sql";

// Field writes of slice 4: a safety clearance, a round and a drain check. Their `id` has NO
// default: the app makes the UUIDv7 once and resends it on every retry (see `membership_requests`).
// The time of the action comes from the phone; `received_at` is the server's clock.

/**
 * `column` is set exactly when `condition` holds. `condition` must never be null: a check that is
 * null passes.
 */
const setExactlyWhen = (condition: SQL, column: AnyPgColumn) =>
  or(and(condition, isNotNull(column)), and(not(condition), isNull(column)))!;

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
    check("rounds_ended_by_check", inArray(table.endedBy, ["person", "system"])),
    check("rounds_ended_pair_check", setExactlyWhen(isNotNull(table.endedAt), table.endedBy)),
    uniqueIndex("rounds_one_running_key").on(table.userId).where(isNull(table.endedAt)),
    index("rounds_transect_running_idx").on(table.transectId).where(isNull(table.endedAt)),
    // A route's rounds in the portal, newest first, paged on (`started_at`, `id`).
    index("rounds_transect_started_idx").on(table.transectId, table.startedAt, table.id),
    index("rounds_last_activity_running_idx").on(table.lastActivityAt).where(isNull(table.endedAt)),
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
    check("drain_checks_outcome_check", inArray(table.outcome, drainCheckOutcomeSchema.options)),
    check(
      "drain_checks_failure_reason_check",
      and(
        setExactlyWhen(eq(table.outcome, "failed"), table.failureReason),
        or(isNull(table.failureReason), inArray(table.failureReason, failureReasonSchema.options)),
      )!,
    ),
    check(
      "drain_checks_failure_text_check",
      setExactlyWhen(
        and(isNotNull(table.failureReason), eq(table.failureReason, "other"))!,
        table.failureText,
      ),
    ),
    check(
      "drain_checks_deleted_pair_check",
      setExactlyWhen(isNotNull(table.deletedAt), table.deletedBy),
    ),
    index("drain_checks_drain_idx")
      .on(table.drainId, table.observedAt.desc(), table.id.desc())
      .where(isNull(table.deletedAt)),
    index("drain_checks_round_idx").on(table.roundId),
    index("drain_checks_organization_observed_idx").on(table.organizationId, table.observedAt),
  ],
);

// The animals of one check. The server makes the `id`: a part of the check, not a field write.
export const drainCheckAnimals = pgTable(
  "drain_check_animals",
  {
    id: uuid("id").default(uuidv7()).primaryKey(),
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
    check("drain_check_animals_kind_check", inArray(table.kind, ["species", "unknown", "other"])),
    check("drain_check_animals_condition_check", inArray(table.condition, ["alive", "dead"])),
    check("drain_check_animals_count_check", gte(table.count, 1)),
    check(
      "drain_check_animals_species_check",
      setExactlyWhen(eq(table.kind, "species"), table.speciesId),
    ),
    check(
      "drain_check_animals_other_name_check",
      setExactlyWhen(eq(table.kind, "other"), table.otherName),
    ),
    index("drain_check_animals_check_idx").on(table.drainCheckId),
  ],
);
