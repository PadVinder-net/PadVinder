import { readFileSync } from "node:fs";
import { eq } from "drizzle-orm";
import { transectRouteSchema, type LineString } from "@padvinder/contracts";
import type { Db } from "./client";
import { transects, workingGroups } from "./schema";
import { drainsAlongLine } from "./transect-route";
import { createTransect } from "./transects";

export type SeedTransectFile = {
  features: {
    properties: { name: string; workingGroup: string; waypoints: [number, number][] };
    geometry: LineString;
  }[];
};

// Read as a file, never imported, so no bundle holds it. The lines run along the recorded street
// network of `overpass-houten.json`, so their street runs name streets.
export const readSeedTransectFile = (): SeedTransectFile =>
  JSON.parse(
    readFileSync(new URL("./seed-data/transects-voorbeeldstad.geojson", import.meta.url), "utf8"),
  );

/**
 * Gives the organization made-up drain routes, each with the drains along its line, made by the
 * system. Does nothing when the organization has any transect. Run it after `seedDrains`.
 */
export async function seedTransects(db: Db, input: { organizationId: string }): Promise<void> {
  const { organizationId } = input;
  const [existing] = await db
    .select({ id: transects.id })
    .from(transects)
    .where(eq(transects.organizationId, organizationId))
    .limit(1);
  if (existing) return;

  const groups = await db
    .select({ id: workingGroups.id, name: workingGroups.name })
    .from(workingGroups)
    .where(eq(workingGroups.organizationId, organizationId));
  for (const feature of readSeedTransectFile().features) {
    const { name, workingGroup, waypoints } = feature.properties;
    const group = groups.find((g) => g.name === workingGroup);
    if (!group) throw new Error(`Seed transect ${name}: no working group ${workingGroup}`);
    const drainIds = await drainsAlongLine(db, {
      organizationId,
      line: feature.geometry,
      exceptIds: [],
    });
    const route = transectRouteSchema.parse({
      waypoints: { type: "MultiPoint", coordinates: waypoints },
      line: feature.geometry,
      drainIds,
    });
    await createTransect(
      db,
      { organizationId, kind: "drain", name, workingGroupId: group.id, active: true, route },
      { kind: "system" },
    );
  }
}
