import { inArray } from "drizzle-orm";
import {
  bigint,
  check,
  geometry,
  index,
  integer,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { uuidv7 } from "../sql";
import { geoJsonLineString } from "./geometry";

// The street network: walkable ways and addresses from OpenStreetMap, fetched per cell of 0.01
// degrees. Like `species`, these tables are platform-wide, not scoped by organization, and hold
// OpenStreetMap data only, never a drain. Only bounding boxes ever leave our server to get them.

const id = () => uuid("id").default(uuidv7()).primaryKey();
const fetchedAt = () =>
  timestamp("fetched_at", { withTimezone: true, mode: "date" }).notNull().defaultNow();

export const streetSegments = pgTable(
  "street_segments",
  {
    id: id(),
    osmWayId: bigint("osm_way_id", { mode: "number" }).notNull(),
    segmentIndex: integer("segment_index").notNull(),
    nodeIds: bigint("node_ids", { mode: "number" }).array().notNull(),
    geom: geoJsonLineString("geom").notNull(),
    highway: text("highway").notNull(),
    name: text("name"),
    cellX: integer("cell_x").notNull(),
    cellY: integer("cell_y").notNull(),
    fetchedAt: fetchedAt(),
  },
  (table) => [
    uniqueIndex("street_segments_way_key").on(table.osmWayId, table.segmentIndex),
    index("street_segments_geom_idx").using("gist", table.geom),
    index("street_segments_node_ids_idx").using("gin", table.nodeIds),
    index("street_segments_name_idx").on(table.name),
  ],
);

export const streetAddresses = pgTable(
  "street_addresses",
  {
    id: id(),
    osmType: text("osm_type").notNull(),
    osmId: bigint("osm_id", { mode: "number" }).notNull(),
    street: text("street").notNull(),
    houseNumber: text("house_number").notNull(),
    location: geometry("location", { type: "point", mode: "xy", srid: 4326 }).notNull(),
    cellX: integer("cell_x").notNull(),
    cellY: integer("cell_y").notNull(),
    fetchedAt: fetchedAt(),
  },
  (table) => [
    check("street_addresses_osm_type_check", inArray(table.osmType, ["node", "way", "relation"])),
    uniqueIndex("street_addresses_osm_key").on(table.osmType, table.osmId),
    index("street_addresses_location_idx").using("gist", table.location),
    index("street_addresses_street_idx").on(table.street),
  ],
);

export const streetNetworkCells = pgTable(
  "street_network_cells",
  {
    cellX: integer("cell_x").notNull(),
    cellY: integer("cell_y").notNull(),
    loadedAt: timestamp("loaded_at", { withTimezone: true, mode: "date" }).notNull().defaultNow(),
    // The Overpass instance's host, or `seed`.
    source: text("source").notNull(),
  },
  (table) => [primaryKey({ columns: [table.cellX, table.cellY] })],
);
