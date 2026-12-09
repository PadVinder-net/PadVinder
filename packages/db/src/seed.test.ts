import { afterEach, beforeEach, expect, test } from "vitest";
import { listOrganizations } from "./admin";
import { eq } from "drizzle-orm";
import {
  auditLogEntries,
  membershipRequests,
  organizationAdmins,
  organizations,
  transects as transectsTable,
  users,
  workingGroupMemberships,
  workingGroups,
} from "./schema";
import { listDrains } from "./drains";
import { listSpecies, officialSpeciesIds } from "./species";
import { listTransects } from "./transects";
import { nobodyViewer } from "./drain-checks-testing";
import { seedDrainPositions } from "./seed-drains";
import { cellsAround, missingStreetCells, STREET_MARGIN_M } from "./street-network/cells";
import { relationExists } from "./sql";
import { assertLocalSeed, seed, SEED_MEMBERSHIP_REQUEST_ID } from "./seed";
import { createTestDatabase, type TestDatabase } from "./testing";

let t: TestDatabase | undefined;
beforeEach(async () => {
  t = await createTestDatabase();
});
afterEach(async () => {
  await t?.drop();
});

test("the seed creates the organizations, groups and people", async () => {
  await seed(t!.db);
  const organizations = await listOrganizations(t!.db);
  expect(organizations.map((o) => [o.name, o.workingGroups.map((g) => g.name)])).toEqual([
    ["Paddentrek Voorbeeldstad", ["Noord", "Zuid"]],
    ["Paddenwerkgroep Fictiefdorp", ["Dorp"]],
  ]);
  expect(await t!.db.select().from(users)).toHaveLength(9);
});

async function adminsByOrganization() {
  const rows = await t!.db
    .select({ organization: organizations.name, email: users.email })
    .from(organizationAdmins)
    .innerJoin(organizations, eq(organizations.id, organizationAdmins.organizationId))
    .innerJoin(users, eq(users.id, organizationAdmins.userId));
  return rows.sort((a, b) => a.organization.localeCompare(b.organization));
}

test("every organization has its admin, and Voorbeeldstad a contact address", async () => {
  await seed(t!.db);
  expect(await adminsByOrganization()).toEqual([
    { organization: "Paddentrek Voorbeeldstad", email: "beheerder@example.test" },
    { organization: "Paddenwerkgroep Fictiefdorp", email: "beheerder-fictiefdorp@example.test" },
  ]);
  const contacts = await t!.db
    .select({ name: organizations.name, contactEmail: organizations.contactEmail })
    .from(organizations);
  expect(contacts.sort((a, b) => a.name.localeCompare(b.name))).toEqual([
    { name: "Paddentrek Voorbeeldstad", contactEmail: "contact-voorbeeldstad@example.test" },
    { name: "Paddenwerkgroep Fictiefdorp", contactEmail: null },
  ]);
  const [fenna] = await t!.db
    .select()
    .from(users)
    .where(eq(users.email, "beheerder-fictiefdorp@example.test"));
  expect(fenna?.name).toBe("Fenna Fictief");
});

test("Voorbeeldstad has a website and a WhatsApp community, and only Noord a group link", async () => {
  await seed(t!.db);
  await seed(t!.db);
  const links = await t!.db
    .select({
      name: organizations.name,
      websiteUrl: organizations.websiteUrl,
      whatsappCommunityUrl: organizations.whatsappCommunityUrl,
    })
    .from(organizations);
  expect(links.sort((a, b) => a.name.localeCompare(b.name))).toEqual([
    {
      name: "Paddentrek Voorbeeldstad",
      websiteUrl: "https://paddentrek-voorbeeldstad.example",
      whatsappCommunityUrl: "https://chat.whatsapp.com/VoorbeeldCommunity",
    },
    { name: "Paddenwerkgroep Fictiefdorp", websiteUrl: null, whatsappCommunityUrl: null },
  ]);
  const groups = await t!.db
    .select({ name: workingGroups.name, whatsappGroupUrl: workingGroups.whatsappGroupUrl })
    .from(workingGroups);
  expect(groups.sort((a, b) => a.name.localeCompare(b.name))).toEqual([
    { name: "Dorp", whatsappGroupUrl: null },
    { name: "Noord", whatsappGroupUrl: "https://chat.whatsapp.com/VoorbeeldNoord" },
    { name: "Zuid", whatsappGroupUrl: null },
  ]);
});

test("organizations that existed without an admin get one", async () => {
  // The shape of a database seeded before organizations had to have an admin.
  await t!.db
    .insert(organizations)
    .values([{ name: "Paddentrek Voorbeeldstad" }, { name: "Paddenwerkgroep Fictiefdorp" }]);
  await seed(t!.db);
  expect(await t!.db.select().from(organizations)).toHaveLength(2);
  expect(await adminsByOrganization()).toEqual([
    { organization: "Paddentrek Voorbeeldstad", email: "beheerder@example.test" },
    { organization: "Paddenwerkgroep Fictiefdorp", email: "beheerder-fictiefdorp@example.test" },
  ]);
  const audit = await t!.db.select().from(auditLogEntries);
  await seed(t!.db);
  expect(await t!.db.select().from(auditLogEntries)).toHaveLength(audit.length);
});

test("everyone with a name has logged in, and a second run keeps the moment", async () => {
  await seed(t!.db);
  const first = await t!.db.select().from(users);
  for (const user of first) {
    if (user.email === "coordinator-dorp@example.test") continue;
    expect(user.lastLoginAt).not.toBeNull();
  }
  await seed(t!.db);
  const second = await t!.db.select().from(users);
  for (const user of second) {
    expect(user.lastLoginAt).toEqual(first.find((u) => u.id === user.id)?.lastLoginAt);
  }
});

test("running it twice changes nothing", async () => {
  await seed(t!.db);
  const audit = await t!.db.select().from(auditLogEntries);
  await seed(t!.db);
  expect(await t!.db.select().from(users)).toHaveLength(9);
  expect(await t!.db.select().from(organizationAdmins)).toHaveLength(2);
  expect(await t!.db.select().from(workingGroupMemberships)).toHaveLength(6);
  expect(await t!.db.select().from(membershipRequests)).toHaveLength(1);
  expect(await t!.db.select().from(auditLogEntries)).toHaveLength(audit.length);
  expect(await listOrganizations(t!.db)).toHaveLength(2);
});

test("the seed takes the tiles of the two salamanders away, and a second run changes nothing", async () => {
  await seed(t!.db);
  const audit = await t!.db.select().from(auditLogEntries);
  await seed(t!.db);
  const withoutTile = (await listSpecies(t!.db))
    .filter((species) => !species.defaultTile)
    .map((species) => species.id);
  expect(withoutTile.sort()).toEqual(
    [officialSpeciesIds.kamsalamander, officialSpeciesIds.kleineWatersalamander].sort(),
  );
  expect(
    audit.filter((entry) => entry.action === "species.updated").map((entry) => entry.details),
  ).toEqual([
    { defaultTileFrom: true, defaultTileTo: false },
    { defaultTileFrom: true, defaultTileTo: false },
  ]);
  expect(await t!.db.select().from(auditLogEntries)).toHaveLength(audit.length);
});

test("the applicant has a pending request for Zuid", async () => {
  await seed(t!.db);
  const rows = await t!.db
    .select({
      id: membershipRequests.id,
      status: membershipRequests.status,
      email: users.email,
      group: workingGroups.name,
    })
    .from(membershipRequests)
    .innerJoin(users, eq(users.id, membershipRequests.userId))
    .innerJoin(workingGroups, eq(workingGroups.id, membershipRequests.workingGroupId));
  expect(rows).toEqual([
    {
      id: SEED_MEMBERSHIP_REQUEST_ID,
      status: "pending",
      email: "aanmelder@example.test",
      group: "Zuid",
    },
  ]);
});

test("a second run keeps a request the developer decided", async () => {
  await seed(t!.db);
  await t!.db
    .update(membershipRequests)
    .set({ status: "withdrawn", decidedAt: new Date() })
    .where(eq(membershipRequests.id, SEED_MEMBERSHIP_REQUEST_ID));
  await seed(t!.db);
  const rows = await t!.db.select().from(membershipRequests);
  expect(rows.map((row) => row.status)).toEqual(["withdrawn"]);
});

test("every address ends in @example.test and every person but one has a name", async () => {
  await seed(t!.db);
  for (const user of await t!.db.select().from(users)) {
    expect(user.email).toMatch(/@example\.test$/);
    // The first coordinator of Dorp never logged in, so has no name yet.
    if (user.email === "coordinator-dorp@example.test") continue;
    expect(user.name).not.toBe("");
  }
});

async function coordinatorsByGroup() {
  const rows = await t!.db
    .select({ group: workingGroups.name, email: users.email })
    .from(workingGroupMemberships)
    .innerJoin(workingGroups, eq(workingGroups.id, workingGroupMemberships.workingGroupId))
    .innerJoin(users, eq(users.id, workingGroupMemberships.userId))
    .where(eq(workingGroupMemberships.isCoordinator, true));
  return rows.sort((a, b) => a.group.localeCompare(b.group));
}

const expectedCoordinators = [
  { group: "Dorp", email: "coordinator-dorp@example.test" },
  { group: "Noord", email: "coordinator@example.test" },
  { group: "Zuid", email: "coordinator-zuid@example.test" },
];

test("every working group has a coordinator; Dorp's never logged in", async () => {
  await seed(t!.db);
  expect(await coordinatorsByGroup()).toEqual(expectedCoordinators);
  const byEmail = async (email: string) =>
    (await t!.db.select().from(users).where(eq(users.email, email)))[0];
  expect(await byEmail("coordinator-zuid@example.test")).toMatchObject({ name: "Zoë Zuid" });
  expect((await byEmail("coordinator-zuid@example.test"))?.lastLoginAt).not.toBeNull();
  expect(await byEmail("coordinator-dorp@example.test")).toMatchObject({
    name: "",
    lastLoginAt: null,
  });
});

test("working groups that existed without a coordinator get one", async () => {
  // The shape of a database seeded before working groups had to have a coordinator.
  await t!.db
    .insert(organizations)
    .values([{ name: "Paddentrek Voorbeeldstad" }, { name: "Paddenwerkgroep Fictiefdorp" }]);
  const [voorbeeldstad, fictiefdorp] = await Promise.all(
    ["Paddentrek Voorbeeldstad", "Paddenwerkgroep Fictiefdorp"].map(
      async (name) =>
        (await t!.db.select().from(organizations).where(eq(organizations.name, name)))[0]!.id,
    ),
  );
  await t!.db.insert(workingGroups).values([
    { organizationId: voorbeeldstad!, name: "Noord", city: "Voorbeeldstad" },
    { organizationId: voorbeeldstad!, name: "Zuid", city: "Voorbeeldstad" },
    { organizationId: fictiefdorp!, name: "Dorp", city: "Fictiefdorp" },
  ]);
  await seed(t!.db);
  expect(await t!.db.select().from(workingGroups)).toHaveLength(3);
  expect(await coordinatorsByGroup()).toEqual(expectedCoordinators);
  const audit = await t!.db.select().from(auditLogEntries);
  await seed(t!.db);
  expect(await t!.db.select().from(auditLogEntries)).toHaveLength(audit.length);
});

test("the seed refuses an https origin", () => {
  expect(() => assertLocalSeed("https://padvinder.example")).toThrow(
    "The seed is for local development only.",
  );
  expect(() => assertLocalSeed("http://localhost:4101")).not.toThrow();
  expect(() => assertLocalSeed(undefined)).not.toThrow();
});

const voorbeeldstadId = async () =>
  (await listOrganizations(t!.db)).find((o) => o.name === "Paddentrek Voorbeeldstad")!.id;

test("the seed gives Voorbeeldstad 24 drains with streets, and a second run changes nothing", async () => {
  await seed(t!.db);
  const organizationId = await voorbeeldstadId();
  const now = new Date();
  const first = await listDrains(t!.db, { organizationId, filter: "all", pageSize: 50, now });
  await seed(t!.db);
  const drains = await listDrains(t!.db, { organizationId, filter: "all", pageSize: 50, now });
  expect(drains).toEqual(first);
  expect(drains.matchingCount).toBe(24);
  expect(drains.drains.filter((d) => d.street !== null).length).toBeGreaterThanOrEqual(23);
  const far = await listDrains(t!.db, {
    organizationId,
    filter: "farFromStreet",
    pageSize: 50,
    now,
  });
  expect(far.matchingCount).toBe(1);
  const positions = await seedDrainPositions(t!.db);
  expect(await missingStreetCells(t!.db, cellsAround(positions, STREET_MARGIN_M))).toEqual([]);
});

test("the seed gives Voorbeeldstad two drain routes with their drains, and a second run changes nothing", async () => {
  await seed(t!.db);
  const audit = await t!.db.select().from(auditLogEntries);
  await seed(t!.db);
  expect(await t!.db.select().from(auditLogEntries)).toHaveLength(audit.length);
  const organizationId = await voorbeeldstadId();
  const { transects } = await listTransects(t!.db, {
    organizationId,
    pageSize: 50,
    viewer: nobodyViewer,
    now: new Date(),
  });
  expect(transects.map((x) => [x.name, x.workingGroup.name, x.kind, x.active])).toEqual([
    ["Rondje Noord", "Noord", "drain", true],
    ["Stationsroute", "Zuid", "drain", true],
  ]);
  expect(transects.every((x) => x.drainCount >= 4)).toBe(true);
  const notInTransect = await listDrains(t!.db, {
    organizationId,
    filter: "notInTransect",
    pageSize: 50,
    now: new Date(),
  });
  expect(notInTransect.matchingCount).toBeGreaterThanOrEqual(4);
  expect(notInTransect.drains.map((d) => d.municipalId)).toContain("VBS-024");
});

test("seed street runs name streets", async () => {
  await seed(t!.db);
  const rows = await t!.db
    .select({
      name: transectsTable.name,
      lengthM: transectsTable.lengthM,
      runs: transectsTable.streetRuns,
    })
    .from(transectsTable);
  expect(rows).toHaveLength(2);
  for (const row of rows) {
    const runs = row.runs as { name: string | null; fromM: number; toM: number }[];
    const named = runs
      .filter((run) => run.name !== null)
      .reduce((sum, run) => sum + run.toM - run.fromM, 0);
    expect(named / row.lengthM).toBeGreaterThan(0.9);
  }
});

test("the seed queues no mail and no job", async () => {
  await seed(t!.db);
  // The seed has no queue: the pg-boss tables are not even there.
  expect(await relationExists(t!.db, "pgboss.job")).toBe(false);
});
