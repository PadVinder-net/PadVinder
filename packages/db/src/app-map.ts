import type { AppMap, AppMapDrain, AppMapTransect } from "@padvinder/contracts";
import { sql } from "drizzle-orm";
import type { Access } from "./access";
import type { Db } from "./client";
import { parseEwkbLineString } from "./schema/geometry";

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

const uuidArray = (ids: readonly string[]) =>
  sql`array[${sql.join(
    ids.map((id) => sql`${id}`),
    sql`, `,
  )}]::uuid[]`;

type OrganizationRow = { id: string; name: string };
type DrainRow = {
  organization_id: string;
  id: string;
  municipal_id: string;
  type: string | null;
  street: string | null;
  house_number: string | null;
  longitude: number;
  latitude: number;
  transects: AppMapDrain["transects"];
};
type TransectRow = {
  organization_id: string;
  id: string;
  name: string;
  kind: AppMapTransect["kind"];
  color: string;
  working_group_id: string;
  working_group_name: string;
  drain_count: number;
  length_m: number;
  line: string;
};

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
  const ids = uuidArray(organizationIds);
  const adminIds = uuidArray(access.adminOfOrganizationIds);
  const groupIds = uuidArray(access.memberships.map((m) => m.workingGroupId));
  const shown = (organizationId: string, workingGroupId: string) =>
    sql`(${sql.raw(organizationId)} = any(${adminIds}) or ${sql.raw(workingGroupId)} = any(${groupIds}))`;

  // One snapshot: a transect saved between the reads must not leave a shown route out of `transects`.
  const [organizationRows, drainRows, transectRows] = await db.transaction(
    async (tx) =>
      [
        await tx.execute<OrganizationRow>(sql`
      select id, name from organizations where id = any(${ids})
      order by name collate "nl-NL-x-icu", id`),
        await tx.execute<DrainRow>(sql`
      select d.organization_id, d.id, d.municipal_id, d.type, d.street, d.house_number,
        st_x(d.location) as longitude, st_y(d.location) as latitude,
        (
          select coalesce(
            jsonb_agg(
              jsonb_build_object(
                'id', t.id, 'name', t.name, 'color', t.color,
                'workingGroupName', wg.name,
                'shown', ${shown("t.organization_id", "t.working_group_id")}
              )
              order by t.name collate "nl-NL-x-icu", t.id
            ),
            '[]'::jsonb
          )
          from transect_drains td
          join transects t on t.id = td.transect_id
          join working_groups wg on wg.id = t.working_group_id
          where td.drain_id = d.id and t.organization_id = d.organization_id
            and t.active and wg.active
        ) as transects
      from drains d
      where d.organization_id = any(${ids})
      order by d.municipal_id collate natural_order, d.id`),
        await tx.execute<TransectRow>(sql`
      select t.organization_id, t.id, t.name, t.kind, t.color, t.working_group_id,
        wg.name as working_group_name,
        (select count(*)::int from transect_drains td where td.transect_id = t.id) as drain_count,
        t.length_m, t.line
      from transects t
      join working_groups wg on wg.id = t.working_group_id
      where t.organization_id = any(${ids}) and t.active and wg.active
        and ${shown("t.organization_id", "t.working_group_id")}
      order by t.name collate "nl-NL-x-icu", t.id`),
      ] as const,
    { isolationLevel: "repeatable read", accessMode: "read only" },
  );

  return {
    organizations: organizationRows.rows.map((organization) => ({
      id: organization.id,
      name: organization.name,
      drains: drainRows.rows
        .filter((d) => d.organization_id === organization.id)
        .map((d) => ({
          id: d.id,
          municipalId: d.municipal_id,
          type: d.type,
          street: d.street,
          houseNumber: d.house_number,
          longitude: d.longitude,
          latitude: d.latitude,
          transects: d.transects,
        })),
      transects: transectRows.rows
        .filter((t) => t.organization_id === organization.id)
        .map((t) => ({
          id: t.id,
          name: t.name,
          kind: t.kind,
          color: t.color,
          workingGroup: { id: t.working_group_id, name: t.working_group_name },
          drainCount: t.drain_count,
          lengthM: t.length_m,
          line: {
            type: "LineString" as const,
            // The contract's line type is [number, number][], the parser's is GeoJSON's Position[].
            coordinates: parseEwkbLineString(t.line).coordinates.map(
              ([x, y]) => [x!, y!] as [number, number],
            ),
          },
        })),
    })),
  };
}
