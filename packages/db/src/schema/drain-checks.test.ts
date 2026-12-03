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
