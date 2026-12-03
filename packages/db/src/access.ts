import { and, eq, gte, isNull } from "drizzle-orm";
import { SAFETY_TEST } from "@padvinder/contracts";
import type { Db } from "./client";
import {
  organizationAdmins,
  safetyClearances,
  users,
  workingGroupMemberships,
  workingGroups,
} from "./schema";

export type Access = {
  isPlatformAdmin: boolean;
  memberships: {
    membershipId: string;
    workingGroupId: string;
    organizationId: string;
    isCoordinator: boolean;
  }[];
  adminOfOrganizationIds: string[];
  /** Seasons with a safety clearance of at least `SAFETY_TEST.minimumVersion`, ascending. */
  safetyClearanceSeasons: number[];
};

/**
 * What a user may be, read from the database. `null` when the user does not exist or deleted
 * their account (a session made in the moment of the deletion never becomes an actor).
 * Memberships of inactive working groups are left out.
 */
export async function getAccess(db: Db, userId: string): Promise<Access | null> {
  const [user] = await db
    .select({ isPlatformAdmin: users.isPlatformAdmin })
    .from(users)
    .where(and(eq(users.id, userId), isNull(users.deletedAt)));
  if (!user) return null;
  const memberships = await db
    .select({
      membershipId: workingGroupMemberships.id,
      workingGroupId: workingGroupMemberships.workingGroupId,
      organizationId: workingGroups.organizationId,
      isCoordinator: workingGroupMemberships.isCoordinator,
    })
    .from(workingGroupMemberships)
    .innerJoin(workingGroups, eq(workingGroups.id, workingGroupMemberships.workingGroupId))
    .where(and(eq(workingGroupMemberships.userId, userId), eq(workingGroups.active, true)));
  const admins = await db
    .select({ organizationId: organizationAdmins.organizationId })
    .from(organizationAdmins)
    .where(eq(organizationAdmins.userId, userId));
  const clearances = await db
    .selectDistinct({ season: safetyClearances.season })
    .from(safetyClearances)
    .where(
      and(
        eq(safetyClearances.userId, userId),
        gte(safetyClearances.testVersion, SAFETY_TEST.minimumVersion),
      ),
    )
    .orderBy(safetyClearances.season);
  return {
    isPlatformAdmin: user.isPlatformAdmin,
    memberships,
    adminOfOrganizationIds: admins.map((row) => row.organizationId),
    safetyClearanceSeasons: clearances.map((row) => row.season),
  };
}
