CREATE TABLE "drain_import_rows" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7(),
	"drain_import_id" uuid NOT NULL,
	"feature_index" integer,
	"municipal_id" text NOT NULL,
	"type" text,
	"type_from" text,
	"original_x" double precision,
	"original_y" double precision,
	"location" geometry(point,4326) NOT NULL,
	"drain_id" uuid,
	"change" text,
	"type_changed" boolean GENERATED ALWAYS AS (drain_id is not null and type is distinct from type_from) STORED NOT NULL,
	"moved_m" double precision GENERATED ALWAYS AS (st_distance(previous_location::geography, location::geography)) STORED,
	"previous_location" geometry(point,4326),
	"street" text,
	"house_number" text,
	"distance_to_street_m" double precision,
	"far_from_street" boolean GENERATED ALWAYS AS ((coalesce(change = 'new', false) or previous_location is not null) and (distance_to_street_m is null or distance_to_street_m > 15)) STORED NOT NULL,
	CONSTRAINT "drain_import_rows_change_check" CHECK ("change" is null or "change" in ('new', 'changed', 'unchanged', 'missing'))
);
--> statement-breakpoint
CREATE TABLE "drain_imports" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7(),
	"organization_id" uuid NOT NULL,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"file_name" text NOT NULL,
	"file_gzip" bytea,
	"error_log_gzip" bytea,
	"file_size_bytes" integer NOT NULL,
	"srid" integer NOT NULL,
	"srid_source" text NOT NULL,
	"status" text DEFAULT 'preparing' NOT NULL,
	"row_count" integer NOT NULL,
	"streets_ready_at" timestamp with time zone,
	"ready_at" timestamp with time zone,
	"failed_at" timestamp with time zone,
	"applied_at" timestamp with time zone,
	"applied_by" uuid,
	"new_count" integer,
	"changed_count" integer,
	"unchanged_count" integer,
	"missing_count" integer,
	"far_from_street_count" integer,
	"overview_drains_stamp" text,
	CONSTRAINT "drain_imports_srid_source_check" CHECK ("srid_source" in ('file', 'form')),
	CONSTRAINT "drain_imports_status_check" CHECK ("status" in ('preparing', 'ready', 'failed', 'applied', 'discarded', 'expired'))
);
--> statement-breakpoint
CREATE TABLE "drain_revisions" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7(),
	"drain_id" uuid NOT NULL,
	"drain_import_id" uuid NOT NULL,
	"before" jsonb NOT NULL,
	"after" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "drains" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7(),
	"organization_id" uuid NOT NULL,
	"municipal_id" text NOT NULL,
	"location" geometry(point,4326) NOT NULL,
	"original_x" double precision NOT NULL,
	"original_y" double precision NOT NULL,
	"original_srid" integer NOT NULL,
	"type" text,
	"street" text,
	"house_number" text,
	"distance_to_street_m" double precision,
	"far_from_street" boolean GENERATED ALWAYS AS (distance_to_street_m is null or distance_to_street_m > 15) STORED NOT NULL,
	"created_by_import_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "street_addresses" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7(),
	"osm_type" text NOT NULL,
	"osm_id" bigint NOT NULL,
	"street" text NOT NULL,
	"house_number" text NOT NULL,
	"location" geometry(point,4326) NOT NULL,
	"cell_x" integer NOT NULL,
	"cell_y" integer NOT NULL,
	"fetched_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "street_addresses_osm_type_check" CHECK ("osm_type" in ('node', 'way', 'relation'))
);
--> statement-breakpoint
CREATE TABLE "street_network_cells" (
	"cell_x" integer,
	"cell_y" integer,
	"loaded_at" timestamp with time zone DEFAULT now() NOT NULL,
	"source" text NOT NULL,
	CONSTRAINT "street_network_cells_pkey" PRIMARY KEY("cell_x","cell_y")
);
--> statement-breakpoint
CREATE TABLE "street_segments" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7(),
	"osm_way_id" bigint NOT NULL,
	"segment_index" integer NOT NULL,
	"node_ids" bigint[] NOT NULL,
	"geom" geometry(LineString,4326) NOT NULL,
	"highway" text NOT NULL,
	"name" text,
	"cell_x" integer NOT NULL,
	"cell_y" integer NOT NULL,
	"fetched_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX "drain_import_rows_municipal_id_key" ON "drain_import_rows" ("drain_import_id","municipal_id");--> statement-breakpoint
CREATE INDEX "drain_import_rows_order_idx" ON "drain_import_rows" ("drain_import_id","municipal_id" collate natural_order,"id");--> statement-breakpoint
CREATE INDEX "drain_imports_organization_created_idx" ON "drain_imports" ("organization_id","created_at");--> statement-breakpoint
CREATE INDEX "drain_imports_status_idx" ON "drain_imports" ("status");--> statement-breakpoint
CREATE INDEX "drain_revisions_drain_idx" ON "drain_revisions" ("drain_id");--> statement-breakpoint
CREATE UNIQUE INDEX "drains_municipal_id_key" ON "drains" ("organization_id","municipal_id");--> statement-breakpoint
CREATE INDEX "drains_organization_order_idx" ON "drains" ("organization_id","municipal_id" collate natural_order,"id");--> statement-breakpoint
CREATE INDEX "drains_location_idx" ON "drains" USING gist ("location");--> statement-breakpoint
CREATE UNIQUE INDEX "street_addresses_osm_key" ON "street_addresses" ("osm_type","osm_id");--> statement-breakpoint
CREATE INDEX "street_addresses_location_idx" ON "street_addresses" USING gist ("location");--> statement-breakpoint
CREATE INDEX "street_addresses_street_idx" ON "street_addresses" ("street");--> statement-breakpoint
CREATE UNIQUE INDEX "street_segments_way_key" ON "street_segments" ("osm_way_id","segment_index");--> statement-breakpoint
CREATE INDEX "street_segments_geom_idx" ON "street_segments" USING gist ("geom");--> statement-breakpoint
CREATE INDEX "street_segments_node_ids_idx" ON "street_segments" USING gin ("node_ids");--> statement-breakpoint
CREATE INDEX "street_segments_name_idx" ON "street_segments" ("name");--> statement-breakpoint
ALTER TABLE "drain_import_rows" ADD CONSTRAINT "drain_import_rows_drain_import_id_drain_imports_id_fkey" FOREIGN KEY ("drain_import_id") REFERENCES "drain_imports"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "drain_import_rows" ADD CONSTRAINT "drain_import_rows_drain_id_drains_id_fkey" FOREIGN KEY ("drain_id") REFERENCES "drains"("id");--> statement-breakpoint
ALTER TABLE "drain_imports" ADD CONSTRAINT "drain_imports_organization_id_organizations_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id");--> statement-breakpoint
ALTER TABLE "drain_imports" ADD CONSTRAINT "drain_imports_created_by_users_id_fkey" FOREIGN KEY ("created_by") REFERENCES "users"("id");--> statement-breakpoint
ALTER TABLE "drain_imports" ADD CONSTRAINT "drain_imports_applied_by_users_id_fkey" FOREIGN KEY ("applied_by") REFERENCES "users"("id");--> statement-breakpoint
ALTER TABLE "drain_revisions" ADD CONSTRAINT "drain_revisions_drain_id_drains_id_fkey" FOREIGN KEY ("drain_id") REFERENCES "drains"("id");--> statement-breakpoint
ALTER TABLE "drain_revisions" ADD CONSTRAINT "drain_revisions_drain_import_id_drain_imports_id_fkey" FOREIGN KEY ("drain_import_id") REFERENCES "drain_imports"("id");--> statement-breakpoint
ALTER TABLE "drains" ADD CONSTRAINT "drains_organization_id_organizations_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id");--> statement-breakpoint
ALTER TABLE "drains" ADD CONSTRAINT "drains_created_by_import_id_drain_imports_id_fkey" FOREIGN KEY ("created_by_import_id") REFERENCES "drain_imports"("id");