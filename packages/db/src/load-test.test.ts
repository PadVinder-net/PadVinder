import { SAFETY_TEST, seasonOf } from "@padvinder/contracts";
import { asc, eq, inArray, or, type SQL } from "drizzle-orm";
import { v7 as uuidv7 } from "uuid";
import { afterEach, beforeEach, expect, test } from "vitest";
import { AdminError } from "./admin";
import { recordDrainCheck } from "./drain-checks";
import { createLoadTestData, LOAD_TEST_ORGANIZATION_NAME, removeLoadTestData } from "./load-test";
import { startRound, stopRound } from "./rounds";
import {
  auditLogEntries,
  drainCheckAnimals,
  drainChecks,
  drainImportRows,
  drainImports,
  drainRevisions,
  drains,
  membershipRequests,
  organizationAdmins,
  organizations,
  rounds,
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

test("refuses when LoadTest users are left without the organization", async () => {
  await t.db
    .insert(users)
    .values({ email: "loadtest-7@example.test", name: "LoadTest 7", emailVerified: true });
  const setup = createLoadTestData(t.db, { users: 1, now });
  await expect(setup).rejects.toMatchObject({ code: "load_test_exists" });
  expect(await t.db.select().from(organizations)).toEqual([]);
});

async function runSomeChecks(data: LoadTestData) {
  const [first, second] = data.users;
  const transect = data.transects[0]!;
  const roundId = uuidv7();
  await startRound(t.db, {
    id: roundId,
    userId: first!.userId,
    transectId: transect.transectId,
    startedAt: now,
    now,
  });
  const check = {
    roundId,
    userId: first!.userId,
    observedAt: now.toISOString(),
    now,
    location: null,
    failureReason: null,
    failureText: null,
    note: null,
  } as const;
  await recordDrainCheck(t.db, {
    ...check,
    id: uuidv7(),
    drainId: transect.drainIds[0]!,
    outcome: "empty",
    animals: [],
  });
  await recordDrainCheck(t.db, {
    ...check,
    id: uuidv7(),
    drainId: transect.drainIds[1]!,
    outcome: "animals",
    animals: [{ kind: "other", otherName: "muis", condition: "alive", count: 1 }],
  });
  const stoppedId = uuidv7();
  await startRound(t.db, {
    id: stoppedId,
    userId: second!.userId,
    transectId: data.transects[1]!.transectId,
    startedAt: now,
    now,
  });
  await stopRound(t.db, { roundId: stoppedId, userId: second!.userId, endedAt: now });
}

type LoadTestData = Awaited<ReturnType<typeof createLoadTestData>>;

/** Rows in the tables teardown deletes from that setup and a run do not fill. */
async function addSideRows(data: LoadTestData, applicantEmail: string) {
  const [transect] = await t.db
    .select({ workingGroupId: transects.workingGroupId })
    .from(transects)
    .where(eq(transects.id, data.transects[0]!.transectId));
  const [drainImport] = await t.db
    .select({ id: drainImports.id })
    .from(drainImports)
    .where(eq(drainImports.organizationId, data.organizationId));
  const drainId = data.transects[0]!.drainIds[0]!;
  await t.db.insert(drainImportRows).values({
    drainImportId: drainImport!.id,
    municipalId: "LT-1-1",
    location: { x: 3.8, y: 52.6 },
    drainId,
  });
  await t.db
    .insert(drainRevisions)
    .values({ drainId, drainImportId: drainImport!.id, before: {}, after: {} });
  await t.db
    .insert(organizationAdmins)
    .values({ userId: data.users[0]!.userId, organizationId: data.organizationId });
  const [applicant] = await t.db
    .insert(users)
    .values({ email: applicantEmail, name: "Aanvrager", emailVerified: true })
    .returning({ id: users.id });
  await t.db.insert(membershipRequests).values({
    id: uuidv7(),
    userId: applicant!.id,
    workingGroupId: transect!.workingGroupId,
    requestedAt: now,
  });
  return { workingGroupId: transect!.workingGroupId, applicantId: applicant!.id };
}

test("teardown removes everything setup and a run made", async () => {
  const data = await createLoadTestData(t.db, { users: 2, now });
  await runSomeChecks(data);
  await addSideRows(data, "aanvrager@example.test");
  expect(await t.db.select().from(drainCheckAnimals)).toHaveLength(1);

  expect(await removeLoadTestData(t.db)).toEqual({ changed: true });

  const organizationId = data.organizationId;
  const userIds = data.users.map((user) => user.userId);
  const transectIds = data.transects.map((transect) => transect.transectId);
  expect(
    await t.db.select().from(organizations).where(eq(organizations.id, organizationId)),
  ).toEqual([]);
  expect(
    await t.db.select().from(workingGroups).where(eq(workingGroups.organizationId, organizationId)),
  ).toEqual([]);
  expect(
    await t.db.select().from(transects).where(eq(transects.organizationId, organizationId)),
  ).toEqual([]);
  expect(
    await t.db.select().from(transectDrains).where(inArray(transectDrains.transectId, transectIds)),
  ).toEqual([]);
  expect(await t.db.select().from(drains).where(eq(drains.organizationId, organizationId))).toEqual(
    [],
  );
  expect(
    await t.db.select().from(drainImports).where(eq(drainImports.organizationId, organizationId)),
  ).toEqual([]);
  expect(await t.db.select().from(rounds).where(eq(rounds.organizationId, organizationId))).toEqual(
    [],
  );
  expect(
    await t.db.select().from(drainChecks).where(eq(drainChecks.organizationId, organizationId)),
  ).toEqual([]);
  expect(await t.db.select().from(drainCheckAnimals)).toEqual([]);
  expect(await t.db.select().from(drainImportRows)).toEqual([]);
  expect(await t.db.select().from(drainRevisions)).toEqual([]);
  expect(await t.db.select().from(membershipRequests)).toEqual([]);
  expect(
    await t.db
      .select()
      .from(organizationAdmins)
      .where(eq(organizationAdmins.organizationId, organizationId)),
  ).toEqual([]);
  expect(
    await t.db
      .select()
      .from(workingGroupMemberships)
      .where(inArray(workingGroupMemberships.userId, userIds)),
  ).toEqual([]);
  expect(
    await t.db.select().from(safetyClearances).where(inArray(safetyClearances.userId, userIds)),
  ).toEqual([]);
  expect(await t.db.select().from(sessions).where(inArray(sessions.userId, userIds))).toEqual([]);
  expect(await t.db.select().from(users).where(inArray(users.id, userIds))).toEqual([]);
  expect(
    await t.db
      .select()
      .from(auditLogEntries)
      .where(
        or(
          eq(auditLogEntries.organizationId, organizationId),
          inArray(auditLogEntries.actorUserId, userIds),
        ),
      ),
  ).toEqual([]);
});

test("teardown leaves other organizations alone", async () => {
  // The other organization is built like the load test's and then renamed, so it has rows in
  // every table teardown deletes from.
  const other = await createLoadTestData(t.db, { users: 2, now });
  await runSomeChecks(other);
  const { workingGroupId, applicantId } = await addSideRows(other, "aanvrager@example.test");
  await t.db
    .update(organizations)
    .set({ name: "Paddentrek Testdorp" })
    .where(eq(organizations.id, other.organizationId));
  for (const [i, user] of other.users.entries()) {
    await t.db
      .update(users)
      .set({ email: `vrijwilliger-${i + 1}@example.test` })
      .where(eq(users.id, user.userId));
  }

  const data = await createLoadTestData(t.db, { users: 2, now });
  await runSomeChecks(data);
  await addSideRows(data, "nog-een-aanvrager@example.test");
  // Matches the load test's addresses but is a member elsewhere, so teardown keeps the account.
  const [member] = await t.db
    .insert(users)
    .values({ email: "loadtest-91@example.test", name: "LoadTest 91", emailVerified: true })
    .returning({ id: users.id });
  await t.db.insert(workingGroupMemberships).values({ userId: member!.id, workingGroupId });
  // A platform admin is never removed, even with such an address.
  const [platformAdmin] = await t.db
    .insert(users)
    .values({
      email: "loadtest-92@example.test",
      name: "LoadTest 92",
      emailVerified: true,
      isPlatformAdmin: true,
    })
    .returning({ id: users.id });

  const organizationId = other.organizationId;
  const userIds = [...other.users.map((user) => user.userId), applicantId, member!.id];
  const transectIds = other.transects.map((transect) => transect.transectId);
  const drainIds = other.transects.flatMap((transect) => transect.drainIds);
  const importIds = t.db
    .select({ id: drainImports.id })
    .from(drainImports)
    .where(eq(drainImports.organizationId, organizationId));
  const checkIds = t.db
    .select({ id: drainChecks.id })
    .from(drainChecks)
    .where(eq(drainChecks.organizationId, organizationId));
  const rowsOf = (where: Record<string, SQL>) =>
    Promise.all(
      Object.entries(where).map(async ([name, condition]) => {
        const table = tables[name as keyof typeof tables];
        return [name, await t.db.select().from(table).where(condition)] as const;
      }),
    ).then(Object.fromEntries);
  const tables = {
    organizations,
    workingGroups,
    workingGroupMemberships,
    organizationAdmins,
    membershipRequests,
    transects,
    transectDrains,
    drains,
    drainImports,
    drainImportRows,
    drainRevisions,
    rounds,
    drainChecks,
    drainCheckAnimals,
    safetyClearances,
    sessions,
    users,
    auditLogEntries,
  };
  const snapshot = () =>
    rowsOf({
      organizations: eq(organizations.id, organizationId),
      workingGroups: eq(workingGroups.organizationId, organizationId),
      workingGroupMemberships: eq(workingGroupMemberships.workingGroupId, workingGroupId),
      organizationAdmins: eq(organizationAdmins.organizationId, organizationId),
      membershipRequests: eq(membershipRequests.workingGroupId, workingGroupId),
      transects: eq(transects.organizationId, organizationId),
      transectDrains: inArray(transectDrains.transectId, transectIds),
      drains: eq(drains.organizationId, organizationId),
      drainImports: eq(drainImports.organizationId, organizationId),
      drainImportRows: inArray(drainImportRows.drainImportId, importIds),
      drainRevisions: inArray(drainRevisions.drainId, drainIds),
      rounds: eq(rounds.organizationId, organizationId),
      drainChecks: eq(drainChecks.organizationId, organizationId),
      drainCheckAnimals: inArray(drainCheckAnimals.drainCheckId, checkIds),
      safetyClearances: inArray(safetyClearances.userId, userIds),
      sessions: inArray(sessions.userId, userIds),
      users: inArray(users.id, [...userIds, platformAdmin!.id]),
      auditLogEntries: or(
        eq(auditLogEntries.organizationId, organizationId),
        inArray(auditLogEntries.actorUserId, userIds),
      )!,
    });
  const before = await snapshot();
  for (const [name, rows] of Object.entries(before)) {
    if (name !== "auditLogEntries") expect(rows, name).not.toEqual([]);
  }
  expect(before.users).toHaveLength(5);

  expect(await removeLoadTestData(t.db)).toEqual({ changed: true });

  expect(await snapshot()).toEqual(before);
  expect(
    await t.db.select().from(organizations).where(eq(organizations.id, data.organizationId)),
  ).toEqual([]);
});

test("teardown twice is unchanged the second time", async () => {
  await createLoadTestData(t.db, { users: 1, now });
  expect(await removeLoadTestData(t.db)).toEqual({ changed: true });
  expect(await removeLoadTestData(t.db)).toEqual({ changed: false });
});

test("teardown removes LoadTest users left without the organization", async () => {
  await t.db
    .insert(users)
    .values({ email: "loadtest-7@example.test", name: "LoadTest 7", emailVerified: true });
  expect(await removeLoadTestData(t.db)).toEqual({ changed: true });
  expect(await t.db.select().from(users)).toEqual([]);
  expect(await createLoadTestData(t.db, { users: 1, now })).toBeTruthy();
});
