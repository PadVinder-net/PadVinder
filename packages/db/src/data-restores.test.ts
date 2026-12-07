import { eq } from "drizzle-orm";
import { afterAll, beforeAll, expect, test } from "vitest";
import { latestDataRestore, markRestored } from "./data-restores";
import { auditLogEntries, dataRestores } from "./schema";
import { createTestDatabase, type TestDatabase } from "./testing";

let t: TestDatabase | undefined;
beforeAll(async () => {
  t = await createTestDatabase();
});
afterAll(async () => {
  await t?.drop();
});

test("latestDataRestore is null on an empty table", async () => {
  expect(await latestDataRestore(t!.db)).toBeNull();
});

test("markRestored adds a row and one audit entry of the system", async () => {
  const backupTakenAt = new Date("2027-03-12T02:00:00Z");
  const now = new Date("2027-03-12T09:30:00Z");
  const { id } = await markRestored(t!.db, { backupTakenAt, now });
  const [row] = await t!.db.select().from(dataRestores).where(eq(dataRestores.id, id));
  expect(row).toMatchObject({ id, restoredAt: now, backupTakenAt });
  const entries = await t!.db
    .select()
    .from(auditLogEntries)
    .where(eq(auditLogEntries.subjectId, id));
  expect(entries).toMatchObject([
    {
      action: "data.restored",
      actorKind: "system",
      actorUserId: null,
      organizationId: null,
      subjectType: "data_restore",
      subjectId: id,
      details: { backupTakenAt: "2027-03-12T02:00:00.000Z" },
    },
  ]);
});

test("latestDataRestore gives the newest of two", async () => {
  const older = await markRestored(t!.db, {
    backupTakenAt: new Date("2027-03-13T02:00:00Z"),
    now: new Date("2027-03-13T08:00:00Z"),
  });
  const newer = await markRestored(t!.db, {
    backupTakenAt: new Date("2027-03-20T02:00:00Z"),
    now: new Date("2027-03-20T08:00:00Z"),
  });
  expect(older.id).not.toBe(newer.id);
  expect(await latestDataRestore(t!.db)).toEqual({
    id: newer.id,
    backupTakenAt: new Date("2027-03-20T02:00:00Z"),
  });
});
