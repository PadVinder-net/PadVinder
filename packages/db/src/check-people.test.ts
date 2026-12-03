import { afterAll, beforeAll, expect, test } from "vitest";
import { DELETED_ACCOUNT_NAME } from "./accounts";
import { createOrganization, createWorkingGroup, updateWorkingGroup } from "./admin";
import {
  describeCheckPerson,
  loadCheckPeople,
  type CheckPersonRecord,
  type CheckViewer,
} from "./check-people";
import { organizationAdmins, users, workingGroupMemberships } from "./schema";
import { createTestDatabase, type TestDatabase } from "./testing";

let t: TestDatabase | undefined;

beforeAll(async () => {
  t = await createTestDatabase();
});
afterAll(async () => {
  await t?.drop();
});

const viewer = (overrides: Partial<CheckViewer> = {}): CheckViewer => ({
  userId: "viewer",
  memberships: [],
  adminOfOrganizationIds: [],
  isPlatformAdmin: false,
  ...overrides,
});
const person = (overrides: Partial<CheckPersonRecord> = {}): CheckPersonRecord => ({
  userId: "person",
  name: "Piet Pad",
  deleted: false,
  workingGroups: [
    { id: "g-noord", name: "Noord" },
    { id: "g-zuid", name: "Zuid" },
  ],
  isAdmin: false,
  ...overrides,
});

test("describeCheckPerson: fellow member and admin see the name; others see the group or Een beheerder", () => {
  const named = { kind: "named", name: "Piet Pad" };
  // A fellow member of one of the person's groups.
  expect(
    describeCheckPerson(
      viewer({ memberships: [{ workingGroupId: "g-zuid", organizationId: "o" }] }),
      "o",
      person(),
    ),
  ).toEqual(named);
  // An admin of the organization, a platform admin, and the person themselves.
  expect(describeCheckPerson(viewer({ adminOfOrganizationIds: ["o"] }), "o", person())).toEqual(
    named,
  );
  expect(describeCheckPerson(viewer({ isPlatformAdmin: true }), "o", person())).toEqual(named);
  expect(describeCheckPerson(viewer({ userId: "person" }), "o", person())).toEqual(named);

  // A member of another group sees the person's first group.
  const outsider = viewer({
    memberships: [{ workingGroupId: "g-west", organizationId: "o" }],
    adminOfOrganizationIds: ["other"],
  });
  expect(describeCheckPerson(outsider, "o", person())).toEqual({
    kind: "memberOf",
    workingGroupName: "Noord",
  });
  // An admin without a membership there is "Een beheerder".
  expect(describeCheckPerson(outsider, "o", person({ workingGroups: [], isAdmin: true }))).toEqual({
    kind: "organizationAdmin",
  });
  // Neither: a former member.
  expect(describeCheckPerson(outsider, "o", person({ workingGroups: [] }))).toEqual({
    kind: "formerMember",
  });
  // A deleted account is that for everyone, also for the platform admin.
  expect(
    describeCheckPerson(viewer({ isPlatformAdmin: true }), "o", person({ deleted: true })),
  ).toEqual({ kind: "deletedAccount" });
});

test("loadCheckPeople reads the name, the active groups of the organization by name, and the admin row", async () => {
  const organization = await createOrganization(
    t!.db,
    { name: "Mensen", adminEmail: "people-admin@example.test" },
    { kind: "system" },
  );
  const other = await createOrganization(
    t!.db,
    { name: "Mensen Andere", adminEmail: "people-other-admin@example.test" },
    { kind: "system" },
  );
  const group = async (organizationId: string, name: string) =>
    (
      await createWorkingGroup(
        t!.db,
        {
          organizationId,
          name,
          city: "Voorbeeldstad",
          coordinatorEmail: `people-${name.toLowerCase()}@example.test`,
        },
        { kind: "system" },
      )
    ).id;
  const zuid = await group(organization.id, "Zuid");
  const ede = await group(organization.id, "Ede");
  const oud = await group(organization.id, "Oud");
  const vreemd = await group(other.id, "Vreemd");
  await updateWorkingGroup(
    t!.db,
    { workingGroupId: oud, patch: { active: false } },
    {
      kind: "system",
    },
  );

  const [member, deleted] = await t!.db
    .insert(users)
    .values([
      { name: "Mia Lid", email: "people-member@example.test" },
      { name: DELETED_ACCOUNT_NAME, email: "people-deleted@example.test", deletedAt: new Date() },
    ])
    .returning({ id: users.id });
  await t!.db.insert(workingGroupMemberships).values(
    [zuid, ede, oud, vreemd].map((workingGroupId) => ({
      userId: member!.id,
      workingGroupId,
      isCoordinator: false,
    })),
  );
  await t!.db.insert(organizationAdmins).values({ userId: member!.id, organizationId: other.id });

  const people = await loadCheckPeople(t!.db, {
    organizationId: organization.id,
    userIds: [member!.id, deleted!.id, organization.adminUserId],
  });
  expect(people.get(member!.id)).toEqual({
    userId: member!.id,
    name: "Mia Lid",
    deleted: false,
    workingGroups: [
      { id: ede, name: "Ede" },
      { id: zuid, name: "Zuid" },
    ],
    isAdmin: false,
  });
  expect(people.get(deleted!.id)).toMatchObject({ deleted: true, workingGroups: [] });
  expect(people.get(organization.adminUserId)).toMatchObject({ workingGroups: [], isAdmin: true });
  expect(await loadCheckPeople(t!.db, { organizationId: organization.id, userIds: [] })).toEqual(
    new Map(),
  );
});
