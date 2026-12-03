import { randomUUID } from "node:crypto";
import {
  createOrganization,
  createTransect,
  createWorkingGroup,
  recordDrainCheck,
  rounds,
  startRound,
  users,
} from "@padvinder/db";
import { createTestDatabase, type TestDatabase } from "@padvinder/db/testing";
import { createTestLogger } from "@padvinder/logging/testing";
import { importTestDrains } from "../../../../packages/db/src/drains-testing";
import { buildTestLine } from "../../../../packages/db/src/transects-testing";
import { eq, sql } from "drizzle-orm";
import { PgBoss } from "pg-boss";
import { afterAll, beforeAll, expect, test } from "vitest";
import {
  ROUND_CLOSING_QUEUE,
  ROUND_CLOSING_QUEUE_OPTIONS,
  registerRoundClosingJob,
} from "./round-closing";

let t: TestDatabase | undefined;
let boss: PgBoss;
let transectId: string;
let drainId: string;
const { logger } = createTestLogger();
const at = (iso: string) => new Date(iso);
const now = at("2027-03-01T21:00:00Z");

beforeAll(async () => {
  t = await createTestDatabase();
  boss = new PgBoss(t.url);
  boss.on("error", (error) => console.error(error));
  await boss.start();
  const organization = await createOrganization(
    t.db,
    { name: "Sluiting", adminEmail: "closing-admin@example.test" },
    { kind: "system" },
  );
  const workingGroup = await createWorkingGroup(
    t.db,
    {
      organizationId: organization.id,
      name: "Noord",
      city: "Voorbeeldstad",
      coordinatorEmail: "closing-coordinator@example.test",
    },
    { kind: "system" },
  );
  await importTestDrains(t.db, {
    organizationId: organization.id,
    createdBy: organization.adminUserId,
    drains: [{ municipalId: "Z-1", longitude: 5.1725, latitude: 52.0465 }],
  });
  const row = await t.db.execute<{ id: string }>(sql`select id from drains`);
  drainId = row.rows[0]!.id;
  const along = [
    { longitude: 5.172, latitude: 52.0465 },
    { longitude: 5.174, latitude: 52.0465 },
  ];
  transectId = (
    await createTransect(
      t.db,
      {
        organizationId: organization.id,
        workingGroupId: workingGroup.id,
        kind: "drain",
        name: "Rondje",
        active: true,
        route: {
          waypoints: {
            type: "MultiPoint",
            coordinates: along.map((p): [number, number] => [p.longitude, p.latitude]),
          },
          line: buildTestLine(along),
          drainIds: [drainId],
        },
      },
      { kind: "system" },
    )
  ).transectId;
});
afterAll(async () => {
  await boss?.stop({ graceful: true, timeout: 5_000 });
  await t?.drop();
});

async function newUser(): Promise<string> {
  const [user] = await t!.db
    .insert(users)
    .values({ name: "Lopen", email: `closing-${randomUUID()}@example.test` })
    .returning({ id: users.id });
  return user!.id;
}

async function started(userId: string, startedAt: string): Promise<string> {
  const result = await startRound(t!.db, {
    id: randomUUID(),
    userId,
    transectId,
    startedAt: at(startedAt),
    now: at(startedAt),
  });
  if (result.outcome !== "created") throw new Error(result.outcome);
  return result.round.id;
}
const rowOf = async (id: string) =>
  (await t!.db.select().from(rounds).where(eq(rounds.id, id)))[0]!;

test("one run closes a round idle for 61 minutes, leaves one idle for 59, and a late check joins the closed round", async () => {
  const idleUser = await newUser();
  const idle = await started(idleUser, "2027-03-01T19:59:00Z");
  const recent = await started(await newUser(), "2027-03-01T20:01:00Z");
  await registerRoundClosingJob(boss, { db: t!.db, logger, now: () => now });
  await boss.send(ROUND_CLOSING_QUEUE);
  await expect.poll(async () => (await rowOf(idle)).endedBy, { timeout: 10_000 }).toBe("system");
  expect((await rowOf(idle)).endedAt).toEqual(at("2027-03-01T19:59:00Z"));
  expect((await rowOf(recent)).endedAt).toBeNull();

  const result = await recordDrainCheck(t!.db, {
    id: randomUUID(),
    drainId,
    roundId: idle,
    observedAt: "2027-03-01T21:05:00.000Z",
    location: null,
    outcome: "empty",
    failureReason: null,
    failureText: null,
    note: null,
    animals: [],
    userId: idleUser,
    now: at("2027-03-01T21:06:00Z"),
  });
  expect(result.outcome).toBe("created");
  const after = await rowOf(idle);
  expect(after.endedBy).toBe("system");
  expect(after.endedAt).toEqual(at("2027-03-01T19:59:00Z"));
});

test("the schedule is every five minutes in Europe/Amsterdam, and registering twice leaves one", async () => {
  await registerRoundClosingJob(boss, { db: t!.db, logger });
  await registerRoundClosingJob(boss, { db: t!.db, logger });
  const schedules = (await boss.getSchedules()).filter((s) => s.name === ROUND_CLOSING_QUEUE);
  expect(schedules).toHaveLength(1);
  expect(schedules[0]).toMatchObject({ cron: "*/5 * * * *", timezone: "Europe/Amsterdam" });
  expect((await boss.getQueue(ROUND_CLOSING_QUEUE))?.deleteAfterSeconds).toBe(
    ROUND_CLOSING_QUEUE_OPTIONS.deleteAfterSeconds,
  );
});
