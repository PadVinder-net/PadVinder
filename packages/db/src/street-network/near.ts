import { sql } from "drizzle-orm";
import type { StreetNetwork } from "@padvinder/contracts";
import type { Db } from "../client";
import { STREET_MARGIN_M } from "./cells";

const METERS_PER_DEGREE_LATITUDE = 111_320;

/**
 * The street segments around an organization's drains: every segment that meets the envelope of
 * the drains expanded by `STREET_MARGIN_M`. No drains, no segments. The box is never the client's.
 */
export async function listStreetSegmentsNear(
  db: Db,
  organizationId: string,
): Promise<StreetNetwork> {
  const marginLatitude = STREET_MARGIN_M / METERS_PER_DEGREE_LATITUDE;
  const result = await db.execute<{
    highway: string;
    name: string | null;
    geometry: StreetNetwork["features"][number]["geometry"];
  }>(sql`
    with bounds as (
      select st_xmin(e) as xmin, st_xmax(e) as xmax, st_ymin(e) as ymin, st_ymax(e) as ymax
      from (select st_extent(location) as e from drains where organization_id = ${organizationId}) x
      where e is not null
    ),
    box as (
      select st_makeenvelope(
        xmin - ${marginLatitude}::float8 / cos(radians(ymax + ${marginLatitude}::float8)),
        ymin - ${marginLatitude}::float8,
        xmax + ${marginLatitude}::float8 / cos(radians(ymax + ${marginLatitude}::float8)),
        ymax + ${marginLatitude}::float8,
        4326
      ) as geom
      from bounds
    )
    select s.highway, s.name, st_asgeojson(s.geom)::jsonb as geometry
    from street_segments s, box
    where s.geom && box.geom
    order by s.osm_way_id, s.segment_index
  `);
  return {
    type: "FeatureCollection",
    features: result.rows.map((row) => ({
      type: "Feature" as const,
      geometry: row.geometry,
      properties: { highway: row.highway, name: row.name },
    })),
  };
}
