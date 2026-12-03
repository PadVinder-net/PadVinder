CREATE TABLE "drain_check_animals" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7(),
	"drain_check_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"species_id" uuid,
	"other_name" text,
	"condition" text NOT NULL,
	"count" integer NOT NULL,
	CONSTRAINT "drain_check_animals_kind_check" CHECK ("kind" in ('species', 'unknown', 'other')),
	CONSTRAINT "drain_check_animals_condition_check" CHECK ("condition" in ('alive', 'dead')),
	CONSTRAINT "drain_check_animals_count_check" CHECK ("count" >= 1),
	CONSTRAINT "drain_check_animals_species_check" CHECK ((((("kind" = 'species') and (("species_id" is not null)))) or (((not ("kind" = 'species')) and (("species_id" is null)))))),
	CONSTRAINT "drain_check_animals_other_name_check" CHECK ((((("kind" = 'other') and (("other_name" is not null)))) or (((not ("kind" = 'other')) and (("other_name" is null))))))
);
--> statement-breakpoint
CREATE TABLE "drain_checks" (
	"id" uuid PRIMARY KEY,
	"organization_id" uuid NOT NULL,
	"drain_id" uuid NOT NULL,
	"round_id" uuid,
	"user_id" uuid NOT NULL,
	"observed_at" timestamp with time zone NOT NULL,
	"received_at" timestamp with time zone DEFAULT now() NOT NULL,
	"outcome" text NOT NULL,
	"failure_reason" text,
	"failure_text" text,
	"note" text,
	"location" geometry(point,4326),
	"location_accuracy_m" double precision,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone,
	"deleted_by" uuid,
	CONSTRAINT "drain_checks_outcome_check" CHECK ("outcome" in ('animals', 'empty', 'failed')),
	CONSTRAINT "drain_checks_failure_reason_check" CHECK ((((((("outcome" = 'failed') and (("failure_reason" is not null)))) or (((not ("outcome" = 'failed')) and (("failure_reason" is null)))))) and (((("failure_reason" is null)) or ("failure_reason" in ('car_on_drain', 'grate_stuck', 'traffic', 'water_or_leaves', 'other')))))),
	CONSTRAINT "drain_checks_failure_text_check" CHECK (((((((("failure_reason" is not null)) and ("failure_reason" = 'other'))) and (("failure_text" is not null)))) or (((not (((("failure_reason" is not null)) and ("failure_reason" = 'other')))) and (("failure_text" is null)))))),
	CONSTRAINT "drain_checks_deleted_pair_check" CHECK (((((("deleted_at" is not null)) and (("deleted_by" is not null)))) or (((not (("deleted_at" is not null))) and (("deleted_by" is null))))))
);
--> statement-breakpoint
CREATE TABLE "rounds" (
	"id" uuid PRIMARY KEY,
	"organization_id" uuid NOT NULL,
	"transect_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"started_at" timestamp with time zone NOT NULL,
	"ended_at" timestamp with time zone,
	"ended_by" text,
	"last_activity_at" timestamp with time zone NOT NULL,
	"received_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "rounds_ended_by_check" CHECK ("ended_by" in ('person', 'system')),
	CONSTRAINT "rounds_ended_pair_check" CHECK (((((("ended_at" is not null)) and (("ended_by" is not null)))) or (((not (("ended_at" is not null))) and (("ended_by" is null))))))
);
--> statement-breakpoint
CREATE TABLE "safety_clearances" (
	"id" uuid PRIMARY KEY,
	"user_id" uuid NOT NULL,
	"season" integer NOT NULL,
	"test_version" integer NOT NULL,
	"passed_at" timestamp with time zone NOT NULL,
	"received_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX "drain_check_animals_check_idx" ON "drain_check_animals" ("drain_check_id");--> statement-breakpoint
CREATE INDEX "drain_checks_drain_idx" ON "drain_checks" ("drain_id","observed_at" DESC NULLS LAST,"id" DESC NULLS LAST) WHERE ("deleted_at" is null);--> statement-breakpoint
CREATE INDEX "drain_checks_round_idx" ON "drain_checks" ("round_id");--> statement-breakpoint
CREATE INDEX "drain_checks_organization_observed_idx" ON "drain_checks" ("organization_id","observed_at");--> statement-breakpoint
CREATE UNIQUE INDEX "rounds_one_running_key" ON "rounds" ("user_id") WHERE ("ended_at" is null);--> statement-breakpoint
CREATE INDEX "rounds_transect_running_idx" ON "rounds" ("transect_id") WHERE ("ended_at" is null);--> statement-breakpoint
CREATE INDEX "rounds_last_activity_running_idx" ON "rounds" ("last_activity_at") WHERE ("ended_at" is null);--> statement-breakpoint
CREATE INDEX "safety_clearances_user_season_idx" ON "safety_clearances" ("user_id","season");--> statement-breakpoint
ALTER TABLE "drain_check_animals" ADD CONSTRAINT "drain_check_animals_drain_check_id_drain_checks_id_fkey" FOREIGN KEY ("drain_check_id") REFERENCES "drain_checks"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "drain_check_animals" ADD CONSTRAINT "drain_check_animals_species_id_species_id_fkey" FOREIGN KEY ("species_id") REFERENCES "species"("id");--> statement-breakpoint
ALTER TABLE "drain_checks" ADD CONSTRAINT "drain_checks_organization_id_organizations_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id");--> statement-breakpoint
ALTER TABLE "drain_checks" ADD CONSTRAINT "drain_checks_drain_id_drains_id_fkey" FOREIGN KEY ("drain_id") REFERENCES "drains"("id");--> statement-breakpoint
ALTER TABLE "drain_checks" ADD CONSTRAINT "drain_checks_round_id_rounds_id_fkey" FOREIGN KEY ("round_id") REFERENCES "rounds"("id");--> statement-breakpoint
ALTER TABLE "drain_checks" ADD CONSTRAINT "drain_checks_user_id_users_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id");--> statement-breakpoint
ALTER TABLE "drain_checks" ADD CONSTRAINT "drain_checks_deleted_by_users_id_fkey" FOREIGN KEY ("deleted_by") REFERENCES "users"("id");--> statement-breakpoint
ALTER TABLE "rounds" ADD CONSTRAINT "rounds_organization_id_organizations_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id");--> statement-breakpoint
ALTER TABLE "rounds" ADD CONSTRAINT "rounds_transect_id_transects_id_fkey" FOREIGN KEY ("transect_id") REFERENCES "transects"("id");--> statement-breakpoint
ALTER TABLE "rounds" ADD CONSTRAINT "rounds_user_id_users_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id");--> statement-breakpoint
ALTER TABLE "safety_clearances" ADD CONSTRAINT "safety_clearances_user_id_users_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id");