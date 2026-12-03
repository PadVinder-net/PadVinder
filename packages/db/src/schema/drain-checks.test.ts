import { afterAll, beforeAll, expect, test } from "vitest";
import { createTestDatabase, type TestDatabase } from "../testing";
import { users } from "../schema/auth";
import { drainCheckAnimals, drainChecks, rounds } from "./drain-checks";
import { drainImports, drains } from "./drains";
import { organizations, workingGroups } from "./organizations";
import { transects } from "./transects";

let t: TestDatabase | undefined;
let ids: { userId: string; organizationId: string; transectId: string; drainId: string };
beforeAll(async () => {
  t = await createTestDatabase();
  const db = t.db;
  const [user] = await db
    .insert(users)
    .values({ name: "", email: "dc@example.test", emailVerified: true })
    .returning({ id: users.id });
  const [org] = await db.insert(organizations).values({ name: "Org" }).returning();
  const [group] = await db
    .insert(workingGroups)
    .values({ organizationId: org!.id, name: "Groep", city: "Enschede" })
    .returning();
  const [transect] = await db
    .insert(transects)
    .values({
      organizationId: org!.id,
      workingGroupId: group!.id,
      kind: "drain",
      name: "Route",
      line: {
        type: "LineString",
        coordinates: [
          [5.17, 52.03],
          [5.171, 52.031],
        ],
      },
      waypoints: { type: "MultiPoint", coordinates: [[5.17, 52.03]] },
      lengthM: 100,
      color: "#ff0000",
    })
    .returning();
  const [imp] = await db
    .insert(drainImports)
    .values({
      organizationId: org!.id,
      createdBy: user!.id,
      fileName: "f.geojson",
      fileSizeBytes: 1,
      srid: 4326,
      sridSource: "form",
      rowCount: 1,
    })
    .returning();
  const [drain] = await db
    .insert(drains)
    .values({
      organizationId: org!.id,
      municipalId: "X-1",
      location: { x: 5.17, y: 52.03 },
      originalX: 5.17,
      originalY: 52.03,
      originalSrid: 4326,
      createdByImportId: imp!.id,
    })
    .returning();
  ids = {
    userId: user!.id,
    organizationId: org!.id,
    transectId: transect!.id,
    drainId: drain!.id,
  };
});
afterAll(async () => {
  await t?.drop();
});

const now = new Date("2027-03-01T10:00:00Z");
const uuid = (n: number) => `019e0000-0000-7000-8000-${String(n).padStart(12, "0")}`;

function round(n: number) {
  return {
    id: uuid(n),
    organizationId: ids.organizationId,
    transectId: ids.transectId,
    userId: ids.userId,
    startedAt: now,
    lastActivityAt: now,
  };
}

test("a second running round for one user violates rounds_one_running_key", async () => {
  await t!.db.insert(rounds).values(round(1));
  await expect(t!.db.insert(rounds).values(round(2))).rejects.toMatchObject({
    cause: { constraint: "rounds_one_running_key" },
  });
});

test("failed without a reason violates its check", async () => {
  await expect(
    t!.db.insert(drainChecks).values({
      id: uuid(10),
      organizationId: ids.organizationId,
      drainId: ids.drainId,
      userId: ids.userId,
      observedAt: now,
      outcome: "failed",
    }),
  ).rejects.toThrow();
});

test("an animal row with count 0 is refused", async () => {
  await t!.db.insert(drainChecks).values({
    id: uuid(11),
    organizationId: ids.organizationId,
    drainId: ids.drainId,
    userId: ids.userId,
    observedAt: now,
    outcome: "animals",
  });
  await expect(
    t!.db.insert(drainCheckAnimals).values({
      drainCheckId: uuid(11),
      kind: "unknown",
      condition: "alive",
      count: 0,
    }),
  ).rejects.toThrow();
});

const check = (n: number, extra: Record<string, unknown> = {}) => ({
  id: uuid(n),
  organizationId: ids.organizationId,
  drainId: ids.drainId,
  userId: ids.userId,
  observedAt: now,
  outcome: "empty",
  ...extra,
});

test("an empty check with a failure text is refused", async () => {
  await expect(
    t!.db.insert(drainChecks).values(check(20, { failureText: "tekst" })),
  ).rejects.toMatchObject({ cause: { constraint: "drain_checks_failure_text_check" } });
});

test("a failed check with reason other needs a failure text", async () => {
  await expect(
    t!.db.insert(drainChecks).values(check(21, { outcome: "failed", failureReason: "other" })),
  ).rejects.toMatchObject({ cause: { constraint: "drain_checks_failure_text_check" } });
});

test("deleted_at and deleted_by come together", async () => {
  await expect(
    t!.db.insert(drainChecks).values(check(22, { deletedAt: now })),
  ).rejects.toMatchObject({ cause: { constraint: "drain_checks_deleted_pair_check" } });
  await expect(
    t!.db.insert(drainChecks).values(check(23, { deletedBy: ids.userId })),
  ).rejects.toMatchObject({ cause: { constraint: "drain_checks_deleted_pair_check" } });
});

test("ended_at and ended_by come together", async () => {
  const other = { ...round(30), userId: ids.userId };
  await expect(t!.db.insert(rounds).values({ ...other, endedAt: now })).rejects.toMatchObject({
    cause: { constraint: "rounds_ended_pair_check" },
  });
  await expect(
    t!.db.insert(rounds).values({ ...round(31), endedBy: "person" }),
  ).rejects.toMatchObject({ cause: { constraint: "rounds_ended_pair_check" } });
});

test("an animal row needs a species exactly for kind species and a name for kind other", async () => {
  const base = { drainCheckId: uuid(11), condition: "alive", count: 1 };
  await expect(
    t!.db.insert(drainCheckAnimals).values({ ...base, kind: "species" }),
  ).rejects.toMatchObject({ cause: { constraint: "drain_check_animals_species_check" } });
  await expect(
    t!.db.insert(drainCheckAnimals).values({ ...base, kind: "other" }),
  ).rejects.toMatchObject({ cause: { constraint: "drain_check_animals_other_name_check" } });
  await expect(
    t!.db.insert(drainCheckAnimals).values({ ...base, kind: "unknown", otherName: "x" }),
  ).rejects.toMatchObject({ cause: { constraint: "drain_check_animals_other_name_check" } });
});
