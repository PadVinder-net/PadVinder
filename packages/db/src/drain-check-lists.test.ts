import { randomUUID } from "node:crypto";
import { officialSpeciesIds, type CreateDrainCheckRequest } from "@padvinder/contracts";
import { afterAll, beforeAll, expect, test } from "vitest";
import { createOrganization, createWorkingGroup } from "./admin";
import type { CheckViewer } from "./check-people";
import { listDrainChecks } from "./drain-check-lists";
import { changeDrainCheck, recordDrainCheck, removeDrainCheck } from "./drain-checks";
import { importTestDrains } from "./drains-testing";
import { users, workingGroupMemberships } from "./schema";
import { createTestDatabase, type TestDatabase } from "./testing";

let t: TestDatabase | undefined;
let organizationId: string;
let drainId: string;
let otherDrainId: string;
/** A volunteer of Noord, named "Lies Lijst". */
let lies: string;

const pad = officialSpeciesIds.gewonePad;

const viewer = (overrides: Partial<CheckViewer> = {}): CheckViewer => ({
  userId: "viewer",
  memberships: [],
  adminOfOrganizationIds: [],
  isPlatformAdmin: false,
  ...overrides,
});

beforeAll(async () => {
  t = await createTestDatabase();
  const organization = await createOrganization(
    t.db,
    { name: "Lijsten", adminEmail: "lists-admin@example.test" },
    { kind: "system" },
  );
  organizationId = organization.id;
  const workingGroupId = (
    await createWorkingGroup(
      t.db,
      {
        organizationId,
        name: "Noord",
        city: "Voorbeeldstad",
        coordinatorEmail: "lists-coordinator@example.test",
      },
      { kind: "system" },
    )
  ).id;
  const [user] = await t.db
    .insert(users)
    .values({ name: "Lies Lijst", email: "lists-volunteer@example.test" })
    .returning({ id: users.id });
  lies = user!.id;
  await t.db.insert(workingGroupMemberships).values({ userId: lies, workingGroupId });
  const { drainIds } = await importTestDrains(t.db, {
    organizationId,
    createdBy: organization.adminUserId,
    drains: [
      { municipalId: "L-1", longitude: 5.1725, latitude: 52.0465 },
      { municipalId: "L-2", longitude: 5.1735, latitude: 52.0465 },
    ],
  });
  drainId = drainIds[0]!;
  otherDrainId = drainIds[1]!;
});
afterAll(async () => {
  await t?.drop();
});

async function recorded(overrides: Partial<CreateDrainCheckRequest>): Promise<string> {
  const body: CreateDrainCheckRequest = {
    id: randomUUID(),
    drainId,
    roundId: null,
    observedAt: "2027-03-01T19:00:00.000Z",
    location: null,
    outcome: "empty",
    failureReason: null,
    failureText: null,
    note: null,
    animals: [],
    ...overrides,
  };
  const result = await recordDrainCheck(t!.db, {
    ...body,
    userId: lies,
    now: new Date(body.observedAt),
  });
  expect(result.outcome).toBe("created");
  return body.id;
}

test("listDrainChecks: the season's checks of the drain, newest first, without removed ones", async () => {
  const early = await recorded({ observedAt: "2027-03-01T19:00:00.000Z" });
  const late = await recorded({
    observedAt: "2027-03-02T19:00:00.000Z",
    outcome: "failed",
    failureReason: "other",
    failureText: "Rooster vast",
    note: "Zwaar deksel",
  });
  const removed = await recorded({ observedAt: "2027-03-03T19:00:00.000Z" });
  await removeDrainCheck(t!.db, {
    checkId: removed,
    userId: lies,
    now: new Date("2027-03-03T19:01:00.000Z"),
  });
  await changeDrainCheck(t!.db, {
    checkId: early,
    userId: lies,
    now: new Date("2027-03-01T20:00:00.000Z"),
    change: { note: "Toch nagekeken" },
  });
  // Last season, and another drain: both left out.
  await recorded({ observedAt: "2026-10-31T22:59:00.000Z" });
  await recorded({ drainId: otherDrainId });

  const { checks, nextCursor } = await listDrainChecks(t!.db, {
    drainId,
    season: 2027,
    viewer: viewer({ isPlatformAdmin: true }),
  });

  expect(nextCursor).toBeNull();
  expect(checks).toEqual([
    {
      id: late,
      observedAt: "2027-03-02T19:00:00.000Z",
      person: { kind: "named", name: "Lies Lijst" },
      outcome: "failed",
      failureReason: "other",
      failureText: "Rooster vast",
      note: "Zwaar deksel",
      changed: false,
      inRound: false,
      animals: [],
    },
    {
      id: early,
      observedAt: "2027-03-01T19:00:00.000Z",
      person: { kind: "named", name: "Lies Lijst" },
      outcome: "empty",
      failureReason: null,
      failureText: null,
      note: "Toch nagekeken",
      changed: true,
      inRound: false,
      animals: [],
    },
  ]);
  // The season starts on 1 November at 00:00 in Amsterdam (23:00 UTC in winter).
  const lastSeason = await listDrainChecks(t!.db, {
    drainId,
    season: 2026,
    viewer: viewer({ isPlatformAdmin: true }),
  });
  expect(lastSeason.checks.map((check) => check.observedAt)).toEqual(["2026-10-31T22:59:00.000Z"]);
});

test("listDrainChecks: equal moments are ordered by ID, newest ID first", async () => {
  const observedAt = "2027-04-01T19:00:00.000Z";
  const ids = [await recorded({ observedAt }), await recorded({ observedAt })].sort();
  const { checks } = await listDrainChecks(t!.db, {
    drainId,
    season: 2027,
    viewer: viewer({ isPlatformAdmin: true }),
  });
  expect(checks.slice(0, 2).map((check) => check.id)).toEqual([ids[1], ids[0]]);
});

test("listDrainChecks: animals carry the species' Dutch name, the other name or onbekend", async () => {
  const id = await recorded({
    observedAt: "2027-05-01T19:00:00.000Z",
    outcome: "animals",
    animals: [
      { kind: "species", speciesId: pad, condition: "alive", count: 2 },
      { kind: "species", speciesId: pad, condition: "dead", count: 1 },
      { kind: "unknown", condition: "dead", count: 1 },
      { kind: "other", otherName: "muis", condition: "dead", count: 1 },
    ],
  });
  const {
    checks: [check],
  } = await listDrainChecks(t!.db, {
    drainId,
    season: 2027,
    viewer: viewer({ isPlatformAdmin: true }),
  });
  expect(check!.id).toBe(id);
  expect(check!.animals).toEqual([
    { kind: "species", speciesId: pad, name: "gewone pad", condition: "alive", count: 2 },
    { kind: "species", speciesId: pad, name: "gewone pad", condition: "dead", count: 1 },
    { kind: "unknown", speciesId: null, name: "onbekend", condition: "dead", count: 1 },
    { kind: "other", speciesId: null, name: "muis", condition: "dead", count: 1 },
  ]);
});

test("listDrainChecks: a viewer outside the maker's groups sees the group, not the name", async () => {
  const { checks } = await listDrainChecks(t!.db, { drainId, season: 2027, viewer: viewer() });
  expect(checks.length).toBeGreaterThan(0);
  for (const check of checks) {
    expect(check.person).toEqual({ kind: "memberOf", workingGroupName: "Noord" });
  }
  expect(JSON.stringify(checks)).not.toContain(lies);
});

test("listDrainChecks: a season without checks gives an empty list", async () => {
  expect(await listDrainChecks(t!.db, { drainId, season: 2030, viewer: viewer() })).toEqual({
    checks: [],
    nextCursor: null,
  });
});

test("listDrainChecks: pages of 50 continue exactly, also between two checks at one moment", async () => {
  const { drainIds } = await importTestDrains(t!.db, {
    organizationId,
    createdBy: lies,
    drains: [{ municipalId: "L-PAGES", longitude: 5.1745, latitude: 52.0465 }],
  });
  const pagedDrainId = drainIds[0]!;
  // 52 checks a minute apart, newest first; the 50th and 51st share their moment, so the page
  // boundary falls between two checks that only their IDs tell apart.
  const moments = Array.from({ length: 52 }, (_, i) =>
    new Date(Date.UTC(2027, 2, 10, 19, 0) - i * 60_000).toISOString(),
  );
  moments[50] = moments[49]!;
  for (const observedAt of moments) await recorded({ drainId: pagedDrainId, observedAt });
  const everything = (
    await listDrainChecks(t!.db, {
      drainId: pagedDrainId,
      season: 2027,
      viewer: viewer({ isPlatformAdmin: true }),
      limit: 100,
    })
  ).checks.map((check) => check.id);
  expect(everything).toHaveLength(52);

  const first = await listDrainChecks(t!.db, {
    drainId: pagedDrainId,
    season: 2027,
    viewer: viewer({ isPlatformAdmin: true }),
  });
  expect(first.checks).toHaveLength(50);
  expect(first.nextCursor).toMatch(/^2027-03-10T18:11:00\.000000Z_/);
  const second = await listDrainChecks(t!.db, {
    drainId: pagedDrainId,
    season: 2027,
    viewer: viewer({ isPlatformAdmin: true }),
    cursor: first.nextCursor!,
  });
  expect(second.nextCursor).toBeNull();
  expect([...first.checks, ...second.checks].map((check) => check.id)).toEqual(everything);
});
