CREATE TABLE "data_restores" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7(),
	"restored_at" timestamp with time zone NOT NULL,
	"backup_taken_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE INDEX "data_restores_restored_at_idx" ON "data_restores" ("restored_at");