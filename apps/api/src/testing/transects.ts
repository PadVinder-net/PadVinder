import type { TransectRoute } from "@padvinder/contracts";
import { createTransect, drains } from "@padvinder/db";
import { buildTestLine } from "@padvinder/db/testing";
import { and, eq, inArray } from "drizzle-orm";
import type { Cast } from "./cast";
import { createCastDrains } from "./drains";
import type { TestApp } from "./login";

const system = { kind: "system" } as const;

// Meters per degree of latitude: close enough for made-up lines.
const METERS_PER_DEGREE_LATITUDE = 111_195;

type Point = { id: string; longitude: number; latitude: number };

async function castDrainsOf(
  ctx: TestApp,
  organizationId: string,
  municipalIds: string[],
): Promise<Point[]> {
  const rows = await ctx.t.db
    .select({ id: drains.id, location: drains.location })
    .from(drains)
    .where(
      and(eq(drains.organizationId, organizationId), inArray(drains.municipalId, municipalIds)),
    );
  return rows
    .map((row) => ({ id: row.id, longitude: row.location.x, latitude: row.location.y }))
    .sort((a, b) => a.longitude - b.longitude);
}

/** A route through the points in the given order, with these drains on it. */
export function routeThrough(
  points: { longitude: number; latitude: number }[],
  drainIds: string[],
): TransectRoute {
  return {
    waypoints: {
      type: "MultiPoint",
      coordinates: [points[0]!, points.at(-1)!].map((p) => [p.longitude, p.latitude]),
    },
    line: buildTestLine(points),
    drainIds,
  };
}

/** The points moved `meters` to the north. */
export const northOf = (points: { longitude: number; latitude: number }[], meters: number) =>
  points.map((p) => ({
    longitude: p.longitude,
    latitude: p.latitude + meters / METERS_PER_DEGREE_LATITUDE,
  }));

/**
 * Made-up transects for the cast: one in `cast.workingGroup` through the cast drains of
 * `cast.organization`, one in `cast.otherGroup` 100 m north without drains, and one in
 * `cast.foreignGroup` through the foreign drain. Makes the cast drains first when they are missing.
 */
export async function createCastTransects(
  ctx: TestApp,
  cast: Cast,
): Promise<{ transectId: string; otherGroupTransectId: string; foreignTransectId: string }> {
  let own = await castDrainsOf(ctx, cast.organization.id, ["T-1", "T-2", "T-10"]);
  let foreign = await castDrainsOf(ctx, cast.otherOrganization.id, ["F-1"]);
  if (own.length === 0 || foreign.length === 0) {
    await createCastDrains(ctx, cast);
    own = await castDrainsOf(ctx, cast.organization.id, ["T-1", "T-2", "T-10"]);
    foreign = await castDrainsOf(ctx, cast.otherOrganization.id, ["F-1"]);
  }
  const { transectId } = await createTransect(
    ctx.t.db,
    {
      organizationId: cast.organization.id,
      workingGroupId: cast.workingGroup.workingGroupId,
      kind: "drain",
      name: "Rondje Noord",
      active: true,
      route: routeThrough(
        own,
        own.map((d) => d.id),
      ),
    },
    system,
  );
  const { transectId: otherGroupTransectId } = await createTransect(
    ctx.t.db,
    {
      organizationId: cast.organization.id,
      workingGroupId: cast.otherGroup.workingGroupId,
      kind: "drain",
      name: "Stationsroute",
      active: true,
      route: routeThrough(northOf(own, 100), []),
    },
    system,
  );
  const f = foreign[0]!;
  const { transectId: foreignTransectId } = await createTransect(
    ctx.t.db,
    {
      organizationId: cast.otherOrganization.id,
      workingGroupId: cast.foreignGroup.workingGroupId,
      kind: "drain",
      name: "Dorpsroute",
      active: true,
      route: routeThrough([f, { longitude: f.longitude + 0.001, latitude: f.latitude }], [f.id]),
    },
    system,
  );
  return { transectId, otherGroupTransectId, foreignTransectId };
}
