import { randomUUID } from "node:crypto";
import { drainStatusFor, type DrainCheckOutcome } from "@padvinder/contracts";
import { and, eq, inArray } from "drizzle-orm";
import { afterAll, beforeAll, expect, test } from "vitest";
import { createOrganization } from "./admin";
import { drainCheckStats, sqlDrainIsDue, toDrainCheckStatus } from "./check-status";
import { importTestDrains } from "./drains-testing";
import { drainChecks, drains, users } from "./schema";
import { createTestDatabase, type TestDatabase } from "./testing";

let t: TestDatabase | undefined;
let organizationId: string;
let otherOrganizationId: string;
let userId: string;
let drainCounter = 0;

const LAT = 52.05;

beforeAll(async () => {
  t = await createTestDatabase();
  const organization = await createOrganization(
    t.db,
    { name: "Status", adminEmail: "status-admin@example.test" },
    { kind: "system" },
  );
  organizationId = organization.id;
  const other = await createOrganization(
    t.db,
    { name: "Status Andere", adminEmail: "status-other-admin@example.test" },
    { kind: "system" },
  );
  otherOrganizationId = other.id;
  const [user] = await t.db
    .insert(users)
    .values({ name: "Controleur", email: "status-checker@example.test" })
    .returning({ id: users.id });
  userId = user!.id;
});
afterAll(async () => {
  await t?.drop();
});

/** New drains in the organization, one per name; returns their IDs by name. */
async function newDrains(names: string[], inOrganization = organizationId) {
  const municipalIds = names.map(() => `S-${++drainCounter}`);
  await importTestDrains(t!.db, {
    organizationId: inOrganization,
    createdBy: userId,
    drains: municipalIds.map((municipalId) => ({
      municipalId,
      longitude: 5.17 + Number(municipalId.slice(2)) * 0.0001,
      latitude: LAT,
    })),
  });
  const rows = await t!.db
    .select({ id: drains.id, municipalId: drains.municipalId })
    .from(drains)
    .where(
      and(eq(drains.organizationId, inOrganization), inArray(drains.municipalId, municipalIds)),
    );
  const byMunicipalId = new Map(rows.map((row) => [row.municipalId, row.id]));
  return Object.fromEntries(names.map((name, i) => [name, byMunicipalId.get(municipalIds[i]!)!]));
}

async function check(
  drainId: string,
  observedAt: string,
  outcome: DrainCheckOutcome,
  options: { removed?: boolean; inOrganization?: string } = {},
) {
  const id = randomUUID();
  const at = new Date(observedAt);
  await t!.db.insert(drainChecks).values({
    id,
    organizationId: options.inOrganization ?? organizationId,
    drainId,
    roundId: null,
    userId,
    observedAt: at,
    receivedAt: at,
    updatedAt: at,
    outcome,
    failureReason: outcome === "failed" ? "grate_stuck" : null,
    failureText: null,
    note: null,
    location: null,
    locationAccuracyM: null,
    ...(options.removed ? { deletedAt: at, deletedBy: userId } : {}),
  });
  return id;
}

test("drainCheckStats leaves removed checks out and counts this season only", async () => {
  const d = await newDrains(["a", "b"]);
  // Season 2027 runs from 1 November 2026 00:00 Amsterdam.
  await check(d.a!, "2026-10-31T23:59:00+01:00", "empty"); // season 2026
  await check(d.a!, "2026-11-01T00:01:00+01:00", "animals");
  await check(d.a!, "2026-11-10T20:00:00+01:00", "failed");
  await check(d.a!, "2026-11-12T20:00:00+01:00", "empty", { removed: true });
  await check(d.b!, "2026-11-11T20:00:00+01:00", "empty", { removed: true });

  const stats = await drainCheckStats(t!.db, { organizationIds: [organizationId], season: 2027 });
  expect(stats.get(d.a!)).toEqual({
    lastCheckedAt: new Date("2026-11-01T00:01:00+01:00"),
    lastAttempt: {
      observedAt: new Date("2026-11-10T20:00:00+01:00"),
      outcome: "failed",
      failureReason: "grate_stuck",
    },
    lastThreeOutcomes: ["failed", "animals", "empty"],
    seasonCheckCount: 2,
  });
  // Only a removed check: as if never checked.
  expect(stats.get(d.b!)).toBeUndefined();
  expect(toDrainCheckStatus(stats.get(d.b!), new Date("2026-11-12T12:00:00Z"))).toEqual({
    status: "due",
    lastCheckedAt: null,
    lastAttempt: null,
    failedThreeTimes: false,
  });
});

test("drainCheckStats reads only the given organizations", async () => {
  const own = await newDrains(["a"]);
  const foreign = await newDrains(["x"], otherOrganizationId);
  await check(own.a!, "2026-11-20T20:00:00+01:00", "empty");
  await check(foreign.x!, "2026-11-20T20:00:00+01:00", "empty", {
    inOrganization: otherOrganizationId,
  });
  const stats = await drainCheckStats(t!.db, { organizationIds: [organizationId], season: 2027 });
  expect(stats.has(own.a!)).toBe(true);
  expect(stats.has(foreign.x!)).toBe(false);
  expect(await drainCheckStats(t!.db, { organizationIds: [], season: 2027 })).toEqual(new Map());
});

test("drainCheckStats with drainIds reads only those drains", async () => {
  const d = await newDrains(["a", "b"]);
  await check(d.a!, "2026-11-20T20:00:00+01:00", "empty");
  await check(d.b!, "2026-11-20T20:00:00+01:00", "empty");
  const input = { organizationIds: [organizationId], season: 2027 };
  const narrowed = await drainCheckStats(t!.db, { ...input, drainIds: [d.a!] });
  expect([...narrowed.keys()]).toEqual([d.a!]);
  expect(await drainCheckStats(t!.db, { ...input, drainIds: [] })).toEqual(new Map());
  expect((await drainCheckStats(t!.db, input)).has(d.b!)).toBe(true);
});

test("a drain whose three newest attempts failed is failedThreeTimes; an empty check in between clears it", async () => {
  const d = await newDrains(["three", "between", "two", "removedOne"]);
  for (const day of [10, 11, 12]) {
    await check(d.three!, `2026-11-${day}T20:00:00+01:00`, "failed");
    await check(d.removedOne!, `2026-11-${day}T20:00:00+01:00`, "failed", {
      removed: day === 11,
    });
  }
  await check(d.between!, "2026-11-10T20:00:00+01:00", "failed");
  await check(d.between!, "2026-11-11T20:00:00+01:00", "empty");
  await check(d.between!, "2026-11-12T20:00:00+01:00", "failed");
  await check(d.between!, "2026-11-13T20:00:00+01:00", "failed");
  await check(d.two!, "2026-11-12T20:00:00+01:00", "failed");
  await check(d.two!, "2026-11-13T20:00:00+01:00", "failed");

  const now = new Date("2026-11-14T12:00:00+01:00");
  const stats = await drainCheckStats(t!.db, { organizationIds: [organizationId], season: 2027 });
  const status = (name: string) => toDrainCheckStatus(stats.get(d[name]!), now);
  expect(status("three")).toMatchObject({
    status: "due",
    lastCheckedAt: null,
    failedThreeTimes: true,
  });
  expect(status("between")).toMatchObject({
    status: "canRecheck",
    lastCheckedAt: new Date("2026-11-11T20:00:00+01:00").toISOString(),
    lastAttempt: { outcome: "failed", failureReason: "grate_stuck" },
    failedThreeTimes: false,
  });
  expect(status("two").failedThreeTimes).toBe(false);
  expect(status("removedOne").failedThreeTimes).toBe(false);
});

test("sqlDrainIsDue agrees with drainStatusFor at 23:59 and 00:01 Amsterdam, 6 and 7 days back", async () => {
  // Each drain has one check (or none), at a moment around a day boundary.
  const moments = {
    sevenBackLate: "2027-03-08T23:59:00+01:00",
    sevenBackEarly: "2027-03-08T00:01:00+01:00",
    sixBackLate: "2027-03-09T23:59:00+01:00",
    sixBackEarly: "2027-03-09T00:01:00+01:00",
    // The week around the change to winter time (25 October 2026, 03:00 CEST becomes 02:00 CET).
    winterSevenBack: "2026-10-24T23:59:00+02:00",
    winterSixBack: "2026-10-25T00:01:00+02:00",
  } as const;
  const names = [...Object.keys(moments), "never", "onlyFailed", "onlyRemoved"];
  const d = await newDrains(names);
  for (const [name, at] of Object.entries(moments)) await check(d[name]!, at, "empty");
  await check(d.onlyFailed!, "2027-03-14T20:00:00+01:00", "failed");
  await check(d.onlyRemoved!, "2027-03-14T20:00:00+01:00", "animals", { removed: true });

  const lastCheckedAt: Record<string, Date | null> = {
    ...Object.fromEntries(Object.entries(moments).map(([n, at]) => [n, new Date(at)])),
    never: null,
    onlyFailed: null,
    onlyRemoved: null,
  };
  const ids = new Set(Object.values(d));
  const sqlDue = async (now: Date) => {
    const rows = await t!.db
      .select({ id: drains.id })
      .from(drains)
      .where(and(eq(drains.organizationId, organizationId), sqlDrainIsDue(now)));
    return new Set(rows.map((row) => row.id).filter((id) => ids.has(id)));
  };
  const tsDue = (now: Date) =>
    new Set(
      names.filter((n) => drainStatusFor(lastCheckedAt[n]!, now) === "due").map((n) => d[n]!),
    );

  const nows = [
    "2027-03-15T00:01:00+01:00",
    "2027-03-15T23:59:00+01:00",
    "2027-03-16T00:01:00+01:00",
    "2026-10-31T00:30:00+01:00",
    "2026-10-31T23:59:00+01:00",
  ].map((iso) => new Date(iso));
  for (const now of nows) expect(await sqlDue(now)).toEqual(tsDue(now));

  // Not by accident equal: pin the rows that sit on the boundary.
  const onMarch15 = await sqlDue(new Date("2027-03-15T00:01:00+01:00"));
  expect(onMarch15.has(d.sevenBackLate!)).toBe(true);
  expect(onMarch15.has(d.sevenBackEarly!)).toBe(true);
  expect(onMarch15.has(d.sixBackLate!)).toBe(false);
  expect(onMarch15.has(d.sixBackEarly!)).toBe(false);
  expect(onMarch15.has(d.never!)).toBe(true);
  expect(onMarch15.has(d.onlyFailed!)).toBe(true);
  expect(onMarch15.has(d.onlyRemoved!)).toBe(true);
  const onOctober31 = await sqlDue(new Date("2026-10-31T00:30:00+01:00"));
  expect(onOctober31.has(d.winterSevenBack!)).toBe(true);
  expect(onOctober31.has(d.winterSixBack!)).toBe(false);
});
