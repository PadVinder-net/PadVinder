import type { CheckPerson } from "@padvinder/contracts";
import { and, eq, inArray } from "drizzle-orm";
import type { Db, DbTransaction } from "./client";
import { organizationAdmins, users, workingGroupMemberships, workingGroups } from "./schema";
import { dutchOrder } from "./sql";

/**
 * Who looks at a check or a running round. The route passes `effectiveActor(actor)`, so an admin
 * without a passkey confirmation sees what they see as a member.
 */
export type CheckViewer = {
  userId: string;
  memberships: { workingGroupId: string; organizationId: string }[];
  adminOfOrganizationIds: string[];
  isPlatformAdmin: boolean;
};

/** A person who made a check or walks a round, as far as one organization is concerned. */
export type CheckPersonRecord = {
  userId: string;
  name: string;
  /** The account was deleted. */
  deleted: boolean;
  /** The person's active working groups in the organization, by Dutch name order. */
  workingGroups: { id: string; name: string }[];
  /** The person is an admin of the organization. */
  isAdmin: boolean;
};

/** The people with these user IDs, as `describeCheckPerson` needs them for one organization. */
export async function loadCheckPeople(
  db: Db | DbTransaction,
  input: { organizationId: string; userIds: string[] },
): Promise<Map<string, CheckPersonRecord>> {
  const userIds = [...new Set(input.userIds)];
  if (userIds.length === 0) return new Map();
  const people = await db
    .select({ id: users.id, name: users.name, deletedAt: users.deletedAt })
    .from(users)
    .where(inArray(users.id, userIds));
  const groups = await db
    .select({
      userId: workingGroupMemberships.userId,
      id: workingGroups.id,
      name: workingGroups.name,
    })
    .from(workingGroupMemberships)
    .innerJoin(workingGroups, eq(workingGroups.id, workingGroupMemberships.workingGroupId))
    .where(
      and(
        inArray(workingGroupMemberships.userId, userIds),
        eq(workingGroups.organizationId, input.organizationId),
        eq(workingGroups.active, true),
      ),
    )
    .orderBy(dutchOrder(workingGroups.name), workingGroups.id);
  const admins = await db
    .select({ userId: organizationAdmins.userId })
    .from(organizationAdmins)
    .where(
      and(
        inArray(organizationAdmins.userId, userIds),
        eq(organizationAdmins.organizationId, input.organizationId),
      ),
    );
  const adminIds = new Set(admins.map((row) => row.userId));
  return new Map(
    people.map((person) => [
      person.id,
      {
        userId: person.id,
        name: person.name,
        deleted: person.deletedAt !== null,
        workingGroups: groups
          .filter((group) => group.userId === person.id)
          .map((group) => ({ id: group.id, name: group.name })),
        isAdmin: adminIds.has(person.id),
      },
    ]),
  );
}

/**
 * The person as the viewer may know them: named, a member of their first group, an admin, a former
 * member or a deleted account (`docs/agents/drain-checks.md`, "Whose name shows").
 */
export function describeCheckPerson(
  viewer: CheckViewer,
  organizationId: string,
  person: CheckPersonRecord,
): CheckPerson {
  if (person.deleted) return { kind: "deletedAccount" };
  const viewerGroups = new Set(viewer.memberships.map((m) => m.workingGroupId));
  if (
    viewer.userId === person.userId ||
    viewer.isPlatformAdmin ||
    viewer.adminOfOrganizationIds.includes(organizationId) ||
    person.workingGroups.some((group) => viewerGroups.has(group.id))
  ) {
    return { kind: "named", name: person.name };
  }
  const [first] = person.workingGroups;
  if (first) return { kind: "memberOf", workingGroupName: first.name };
  return person.isAdmin ? { kind: "organizationAdmin" } : { kind: "formerMember" };
}
