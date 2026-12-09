import type { ContactResponse } from "@padvinder/contracts";
import { and, asc, eq, inArray } from "drizzle-orm";
import type { Db } from "./client";
import { organizations, workingGroups } from "./schema";
import { dutchOrder } from "./sql";

/**
 * The organizations in `organizationIds`, each with those of `workingGroupIds` that belong to it
 * and are active, by name in Dutch order. Without links they are listed too, with `null`.
 */
export async function listContactLinks(
  db: Db,
  input: { organizationIds: string[]; workingGroupIds: string[] },
): Promise<ContactResponse["organizations"]> {
  if (input.organizationIds.length === 0) return [];
  const organizationRows = await db
    .select({
      id: organizations.id,
      name: organizations.name,
      websiteUrl: organizations.websiteUrl,
      whatsappCommunityUrl: organizations.whatsappCommunityUrl,
    })
    .from(organizations)
    .where(inArray(organizations.id, input.organizationIds))
    .orderBy(dutchOrder(organizations.name), asc(organizations.id));
  const groupRows =
    input.workingGroupIds.length === 0
      ? []
      : await db
          .select({
            id: workingGroups.id,
            name: workingGroups.name,
            whatsappGroupUrl: workingGroups.whatsappGroupUrl,
            organizationId: workingGroups.organizationId,
          })
          .from(workingGroups)
          .where(
            and(
              inArray(workingGroups.id, input.workingGroupIds),
              inArray(workingGroups.organizationId, input.organizationIds),
              eq(workingGroups.active, true),
            ),
          )
          .orderBy(dutchOrder(workingGroups.name), asc(workingGroups.id));
  return organizationRows.map((organization) => ({
    ...organization,
    workingGroups: groupRows
      .filter((group) => group.organizationId === organization.id)
      .map(({ id, name, whatsappGroupUrl }) => ({ id, name, whatsappGroupUrl })),
  }));
}
