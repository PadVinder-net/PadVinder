import type { AppMap, AppMapDrainTransect, AppMapTransect } from "@padvinder/contracts";
import { and, eq, inArray, or, sql, type AnyColumn } from "drizzle-orm";
import type { Access } from "./access";
import type { Db } from "./client";
import { drains, organizations, transectDrains, transects, workingGroups } from "./schema";

export type AppMapAccess = Pick<Access, "memberships" | "adminOfOrganizationIds">;

/** The organizations of the memberships and the admin rows, each once. A platform admin's flag adds none. */
export function appMapOrganizationIds(access: AppMapAccess): string[] {
  return [
    ...new Set([
      ...access.memberships.map((m) => m.organizationId),
      ...access.adminOfOrganizationIds,
    ]),
  ];
}

const dutch = (column: AnyColumn) => sql`${column} collate "nl-NL-x-icu"`;

/**
 * What the app's map shows: per organization the person belongs to, every drain and the active
 * transects of active working groups they may see. "Shown": the transect's organization is one
 * the person administers, or its working group is one of their memberships. A drain also names
 * the active transects it is on that are not shown (`shown: false`), without their lines.
 */
export async function getAppMap(
  db: Db,
  input: { access: AppMapAccess; organizationIds: readonly string[] },
): Promise<AppMap> {
  const { access, organizationIds } = input;
  if (organizationIds.length === 0) return { organizations: [] };
  const ids = [...organizationIds];
  // One rule for "shown", used for a drain's routes and for the routes with their lines.
  const shown = or(
    inArray(transects.organizationId, access.adminOfOrganizationIds),
    inArray(
      transects.workingGroupId,
      access.memberships.map((m) => m.workingGroupId),
    ),
  )!;
  const visibleTransect = and(transects.active, workingGroups.active);

  // One snapshot: a transect saved between the reads must not leave a shown route out of `transects`.
  const [organizationRows, drainRows, drainTransectRows, transectRows] = await db.transaction(
    async (tx) =>
      [
        await tx
          .select({ id: organizations.id, name: organizations.name })
          .from(organizations)
          .where(inArray(organizations.id, ids))
          .orderBy(dutch(organizations.name), organizations.id),
        await tx
          .select({
            organizationId: drains.organizationId,
            id: drains.id,
            municipalId: drains.municipalId,
            type: drains.type,
            street: drains.street,
            houseNumber: drains.houseNumber,
            location: drains.location,
          })
          .from(drains)
          .where(inArray(drains.organizationId, ids))
          .orderBy(sql`${drains.municipalId} collate natural_order`, drains.id),
        await tx
          .select({
            drainId: transectDrains.drainId,
            id: transects.id,
            name: transects.name,
            color: transects.color,
            workingGroupName: workingGroups.name,
            shown: sql<boolean>`${shown}`,
          })
          .from(transectDrains)
          .innerJoin(transects, eq(transects.id, transectDrains.transectId))
          .innerJoin(workingGroups, eq(workingGroups.id, transects.workingGroupId))
          .innerJoin(
            drains,
            and(
              eq(drains.id, transectDrains.drainId),
              eq(drains.organizationId, transects.organizationId),
            ),
          )
          .where(and(inArray(transects.organizationId, ids), visibleTransect))
          .orderBy(dutch(transects.name), transects.id),
        await tx
          .select({
            organizationId: transects.organizationId,
            id: transects.id,
            name: transects.name,
            kind: transects.kind,
            color: transects.color,
            workingGroupId: transects.workingGroupId,
            workingGroupName: workingGroups.name,
            lengthM: transects.lengthM,
            line: transects.line,
          })
          .from(transects)
          .innerJoin(workingGroups, eq(workingGroups.id, transects.workingGroupId))
          .where(and(inArray(transects.organizationId, ids), visibleTransect, shown))
          .orderBy(dutch(transects.name), transects.id),
      ] as const,
    { isolationLevel: "repeatable read", accessMode: "read only" },
  );

  // Rows come ordered by route name, so each drain's list keeps that order.
  const transectsOfDrain = new Map<string, AppMapDrainTransect[]>();
  const drainCounts = new Map<string, number>();
  for (const { drainId, ...transect } of drainTransectRows) {
    const list = transectsOfDrain.get(drainId) ?? [];
    list.push(transect);
    transectsOfDrain.set(drainId, list);
    drainCounts.set(transect.id, (drainCounts.get(transect.id) ?? 0) + 1);
  }

  return {
    organizations: organizationRows.map((organization) => ({
      id: organization.id,
      name: organization.name,
      drains: drainRows
        .filter((d) => d.organizationId === organization.id)
        .map((d) => ({
          id: d.id,
          municipalId: d.municipalId,
          type: d.type,
          street: d.street,
          houseNumber: d.houseNumber,
          longitude: d.location.x,
          latitude: d.location.y,
          transects: transectsOfDrain.get(d.id) ?? [],
          // Filled in Task 7
          checkStatus: {
            status: "due" as const,
            lastCheckedAt: null,
            lastAttempt: null,
            failedThreeTimes: false,
          },
          ownChecks: [],
        })),
      transects: transectRows
        .filter((t) => t.organizationId === organization.id)
        .map((t) => ({
          id: t.id,
          name: t.name,
          kind: t.kind as AppMapTransect["kind"],
          color: t.color,
          workingGroup: { id: t.workingGroupId, name: t.workingGroupName },
          drainCount: drainCounts.get(t.id) ?? 0,
          lengthM: t.lengthM,
          // Filled in Task 7
          checkStatus: { status: "due" as const, decidingAttemptAt: null },
          runningRounds: [],
          line: {
            type: "LineString" as const,
            // The contract's line type is [number, number][], the column's is GeoJSON's Position[].
            coordinates: t.line.coordinates.map(([x, y]) => [x!, y!] as [number, number]),
          },
        })),
    })),
  };
}
