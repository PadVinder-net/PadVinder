import { eq } from "drizzle-orm";
import { QueryBuilder } from "drizzle-orm/pg-core";
import type { StreetNetwork } from "@padvinder/contracts";
import type { Db } from "../client";
import { drains, streetSegments } from "../schema";
import { asGeoJson, boxesMeet, extent, marginEnvelope } from "../sql";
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
  const box = new QueryBuilder()
    .select({ geom: marginEnvelope(extent(drains.location), marginLatitude).as("geom") })
    .from(drains)
    .where(eq(drains.organizationId, organizationId))
    .as("box");
  const rows = await db
    .select({
      highway: streetSegments.highway,
      name: streetSegments.name,
      geometry: asGeoJson<StreetNetwork["features"][number]["geometry"]>(streetSegments.geom),
    })
    .from(streetSegments)
    .innerJoin(box, boxesMeet(streetSegments.geom, box.geom))
    .orderBy(streetSegments.osmWayId, streetSegments.segmentIndex);
  return {
    type: "FeatureCollection",
    features: rows.map((row) => ({
      type: "Feature" as const,
      geometry: row.geometry,
      properties: { highway: row.highway, name: row.name },
    })),
  };
}
