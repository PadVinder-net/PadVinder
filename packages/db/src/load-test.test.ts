import { SAFETY_TEST, seasonOf } from "@padvinder/contracts";
import { asc, eq } from "drizzle-orm";
import { afterEach, beforeEach, expect, test } from "vitest";
import { AdminError } from "./admin";
import { createLoadTestData, LOAD_TEST_ORGANIZATION_NAME } from "./load-test";
import {
  auditLogEntries,
  drains,
  organizations,
  safetyClearances,
  sessions,
  transectDrains,
  transects,
  users,
  workingGroupMemberships,
  workingGroups,
} from "./schema";
import { createTestDatabase, type TestDatabase } from "./testing";

let t: TestDatabase;
beforeEach(async () => {
  t = await createTestDatabase();
});
afterEach(async () => {
  await t.drop();
});

const now = new Date("2027-03-01T19:00:00Z");

test("creates 10 drain transects of 12 drains and n members with a clearance and a session", async () => {
  const data = await createLoadTestData(t.db, { users: 3, now });

  const [organization] = await t.db
    .select()
    .from(organizations)
    .where(eq(organizations.id, data.organizationId));
  expect(organization?.name).toBe(LOAD_TEST_ORGANIZATION_NAME);
  const groups = await t.db
    .select()
    .from(workingGroups)
    .where(eq(workingGroups.organizationId, data.organizationId));
  expect(groups).toHaveLength(1);

  const storedTransects = await t.db
    .select()
    .from(transects)
    .where(eq(transects.organizationId, data.organizationId));
  expect(storedTransects).toHaveLength(10);
  expect(storedTransects.every((row) => row.kind === "drain")).toBe(true);
  expect(storedTransects.every((row) => row.workingGroupId === groups[0]!.id)).toBe(true);
  expect(storedTransects.every((row) => row.lengthM > 0)).toBe(true);
  expect(
    await t.db.select().from(drains).where(eq(drains.organizationId, data.organizationId)),
  ).toHaveLength(120);

  expect(data.transects).toHaveLength(10);
  for (const transect of data.transects) {
    expect(transect.drainIds).toHaveLength(12);
    const stored = await t.db
      .select({ drainId: transectDrains.drainId })
      .from(transectDrains)
      .where(eq(transectDrains.transectId, transect.transectId))
      .orderBy(asc(transectDrains.position));
    expect(stored.map((row) => row.drainId)).toEqual(transect.drainIds);
  }

  expect(data.users).toHaveLength(3);
  for (const user of data.users) {
    const memberships = await t.db
      .select()
      .from(workingGroupMemberships)
      .where(eq(workingGroupMemberships.userId, user.userId));
    expect(memberships).toEqual([
      expect.objectContaining({ workingGroupId: groups[0]!.id, isCoordinator: false }),
    ]);
    const clearances = await t.db
      .select()
      .from(safetyClearances)
      .where(eq(safetyClearances.userId, user.userId));
    expect(clearances).toEqual([
      expect.objectContaining({ season: seasonOf(now), testVersion: SAFETY_TEST.version }),
    ]);
    const userSessions = await t.db.select().from(sessions).where(eq(sessions.userId, user.userId));
    expect(userSessions).toHaveLength(1);
    expect(userSessions[0]!.token).toBe(user.sessionToken);
    expect(userSessions[0]!.expiresAt.getTime()).toBeGreaterThan(now.getTime());
  }
  expect(await t.db.select().from(users)).toHaveLength(3);
});

test("refuses when LoadTest exists", async () => {
  await createLoadTestData(t.db, { users: 1, now });
  const second = createLoadTestData(t.db, { users: 1, now });
  await expect(second).rejects.toBeInstanceOf(AdminError);
  await expect(second).rejects.toMatchObject({ code: "load_test_exists" });
  expect(await t.db.select().from(users)).toHaveLength(1);
});

test("writes no audit entry", async () => {
  await createLoadTestData(t.db, { users: 2, now });
  expect(await t.db.select().from(auditLogEntries)).toEqual([]);
});
