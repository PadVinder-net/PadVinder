CREATE TABLE "transect_drains" (
	"transect_id" uuid,
	"drain_id" uuid,
	"position" integer NOT NULL,
	CONSTRAINT "transect_drains_pkey" PRIMARY KEY("transect_id","drain_id")
);
--> statement-breakpoint
CREATE TABLE "transects" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7(),
	"organization_id" uuid NOT NULL,
	"working_group_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"name" text NOT NULL,
	"line" geometry(LineString,4326) NOT NULL,
	"waypoints" geometry(MultiPoint,4326) NOT NULL,
	"length_m" double precision NOT NULL,
	"street_runs" jsonb DEFAULT '[]' NOT NULL,
	"color" text NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "transects_kind_check" CHECK ("kind" in ('drain', 'regular'))
);
--> statement-breakpoint
ALTER TABLE "drain_import_rows" ADD COLUMN "no_longer_along" jsonb DEFAULT '[]' NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "transect_drains_position_key" ON "transect_drains" ("transect_id","position");--> statement-breakpoint
CREATE INDEX "transect_drains_drain_idx" ON "transect_drains" ("drain_id");--> statement-breakpoint
CREATE UNIQUE INDEX "transects_name_key" ON "transects" ("working_group_id",lower("name"));--> statement-breakpoint
CREATE INDEX "transects_organization_name_idx" ON "transects" ("organization_id","name" collate "nl-NL-x-icu","id");--> statement-breakpoint
CREATE INDEX "transects_line_idx" ON "transects" USING gist ("line");--> statement-breakpoint
ALTER TABLE "transect_drains" ADD CONSTRAINT "transect_drains_transect_id_transects_id_fkey" FOREIGN KEY ("transect_id") REFERENCES "transects"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "transect_drains" ADD CONSTRAINT "transect_drains_drain_id_drains_id_fkey" FOREIGN KEY ("drain_id") REFERENCES "drains"("id");--> statement-breakpoint
ALTER TABLE "transects" ADD CONSTRAINT "transects_organization_id_organizations_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id");--> statement-breakpoint
ALTER TABLE "transects" ADD CONSTRAINT "transects_working_group_id_working_groups_id_fkey" FOREIGN KEY ("working_group_id") REFERENCES "working_groups"("id");