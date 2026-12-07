import { index, pgTable, timestamp, uuid } from "drizzle-orm/pg-core";
import { uuidv7 } from "../sql";

// One row per restore of the database from a backup (`pnpm admin mark-restored`). The server makes
// the ID: this is not a write from the field.
export const dataRestores = pgTable(
  "data_restores",
  {
    id: uuid("id").default(uuidv7()).primaryKey(),
    restoredAt: timestamp("restored_at", { withTimezone: true, mode: "date" }).notNull(),
    backupTakenAt: timestamp("backup_taken_at", { withTimezone: true, mode: "date" }).notNull(),
  },
  (table) => [index("data_restores_restored_at_idx").on(table.restoredAt)],
);
