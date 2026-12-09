import type { ManagedWorkingGroup } from "@padvinder/contracts";
import { and, asc, eq, exists, inArray, isNull, or, type SQL } from "drizzle-orm";
import type { Access } from "./access";
import type { Db } from "./client";
import {
  membershipRequests,
  organizations,
  users,
  workingGroupMemberships,
  workingGroups,
} from "./schema";
import { dutchOrder } from "./sql";

export type { ManagedWorkingGroup };

function selectManagedWorkingGroups(db: Db) {
  return db
    .select({
      id: workingGroups.id,
      name: workingGroups.name,
      city: workingGroups.city,
      active: workingGroups.active,
      organization: { id: organizations.id, name: organizations.name },
      memberCount: db.$count(
        workingGroupMemberships,
        and(
          eq(workingGroupMemberships.workingGroupId, workingGroups.id),
          exists(
            db
              .select({ id: users.id })
              .from(users)
              .where(and(eq(users.id, workingGroupMemberships.userId), isNull(users.deletedAt))),
          ),
        ),
      ),
      pendingRequestCount: db.$count(
        membershipRequests,
        and(
          eq(membershipRequests.workingGroupId, workingGroups.id),
          eq(membershipRequests.status, "pending"),
        ),
      ),
      whatsappGroupUrl: workingGroups.whatsappGroupUrl,
    })
    .from(workingGroups)
    .innerJoin(organizations, eq(organizations.id, workingGroups.organizationId))
    .$dynamic();
}

/**
 * The working groups the user administers: for a platform admin every group; otherwise every
 * group, active or not, of the organizations they are an admin of, and the active groups they
 * coordinate (`getAccess` already leaves out inactive groups). Each group once, sorted by
 * organization name and then by name, in Dutch order.
 */
export async function listManagedWorkingGroups(
  db: Db,
  access: Access,
): Promise<ManagedWorkingGroup[]> {
  let where: SQL | undefined;
  if (!access.isPlatformAdmin) {
    const coordinated = access.memberships
      .filter((membership) => membership.isCoordinator)
      .map((membership) => membership.workingGroupId);
    const scopes: SQL[] = [];
    if (access.adminOfOrganizationIds.length > 0) {
      scopes.push(inArray(workingGroups.organizationId, access.adminOfOrganizationIds));
    }
    if (coordinated.length > 0) {
      scopes.push(and(inArray(workingGroups.id, coordinated), eq(workingGroups.active, true))!);
    }
    if (scopes.length === 0) return [];
    where = or(...scopes);
  }
  return selectManagedWorkingGroups(db)
    .where(where)
    .orderBy(
      dutchOrder(organizations.name),
      asc(organizations.id),
      dutchOrder(workingGroups.name),
      asc(workingGroups.id),
    );
}

/** One working group, or `null`. Not scoped: the route decides whether the actor may see it. */
export async function getManagedWorkingGroup(
  db: Db,
  workingGroupId: string,
): Promise<ManagedWorkingGroup | null> {
  const [row] = await selectManagedWorkingGroups(db).where(eq(workingGroups.id, workingGroupId));
  return row ?? null;
}
