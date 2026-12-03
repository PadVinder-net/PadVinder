import { seasonOf } from "@padvinder/contracts";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, expect, test } from "vitest";
import { listOrganizations } from "./admin";
import { getAppMap } from "./app-map";
import { currentSafetyClearance } from "./safety-clearances";
import { drainCheckAnimals, drainChecks, rounds, safetyClearances, users } from "./schema";
import { seed } from "./seed";
import { createTestDatabase, type TestDatabase } from "./testing";

let t: TestDatabase | undefined;
beforeAll(async () => {
  t = await createTestDatabase();
  await seed(t.db);
});
afterAll(async () => {
  await t?.drop();
});

async function voorbeeldstad() {
  const organization = (await listOrganizations(t!.db)).find(
    (o) => o.name === "Paddentrek Voorbeeldstad",
  );
  return organization!.id;
}

async function userId(email: string) {
  const [row] = await t!.db.select({ id: users.id }).from(users).where(eq(users.email, email));
  return row!.id;
}

async function mapOfVoorbeeldstad() {
  const organizationId = await voorbeeldstad();
  const access = { memberships: [], adminOfOrganizationIds: [organizationId] };
  const viewer = await userId("beheerder@example.test");
  const map = await getAppMap(t!.db, {
    access,
    organizationIds: [organizationId],
    userId: viewer,
    viewer: { userId: viewer, isPlatformAdmin: false, ...access },
    now: new Date(),
  });
  return map.organizations[0]!;
}

test("Rondje Noord is recently checked, Stationsroute is due, one drain failed three times", async () => {
  const map = await mapOfVoorbeeldstad();
  const status = (name: string) =>
    map.transects.find((transect) => transect.name === name)?.checkStatus.status;
  expect(status("Rondje Noord")).toBe("recentlyChecked");
  expect(status("Stationsroute")).toBe("due");
  expect(map.drains.filter((drain) => drain.checkStatus.failedThreeTimes)).toHaveLength(1);
  expect(map.transects.flatMap((transect) => transect.runningRounds)).toEqual([]);
});

test("the seeded checks hold one empty drain, one with animals and an other animal", async () => {
  const checks = await t!.db.select().from(drainChecks);
  expect(checks.filter((check) => check.outcome === "empty").length).toBeGreaterThanOrEqual(1);
  expect(checks.filter((check) => check.outcome === "animals")).toHaveLength(1);
  expect(checks.filter((check) => check.outcome === "failed")).toHaveLength(3);
  const animals = await t!.db.select().from(drainCheckAnimals);
  expect(
    animals.map(({ kind, otherName, condition, count }) => ({ kind, otherName, condition, count })),
  ).toEqual(
    expect.arrayContaining([
      { kind: "species", otherName: null, condition: "alive", count: 2 },
      { kind: "species", otherName: null, condition: "dead", count: 1 },
      { kind: "other", otherName: "muis", condition: "dead", count: 1 },
    ]),
  );
  expect(animals).toHaveLength(3);
  const ended = await t!.db.select().from(rounds);
  expect(ended).toHaveLength(2);
  expect(ended.every((round) => round.endedBy === "person")).toBe(true);
});

test("the volunteer and the coordinator of Noord have a clearance for this season", async () => {
  const season = seasonOf(new Date());
  for (const email of ["vrijwilliger@example.test", "coordinator@example.test"]) {
    const clearance = await currentSafetyClearance(t!.db, { userId: await userId(email), season });
    expect(clearance).not.toBeNull();
  }
});

test("a second run adds nothing", async () => {
  const count = async () => ({
    rounds: (await t!.db.select().from(rounds)).length,
    checks: (await t!.db.select().from(drainChecks)).length,
    animals: (await t!.db.select().from(drainCheckAnimals)).length,
    clearances: (await t!.db.select().from(safetyClearances)).length,
  });
  const before = await count();
  await seed(t!.db);
  expect(await count()).toEqual(before);
});
