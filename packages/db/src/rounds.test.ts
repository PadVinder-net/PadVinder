import { randomUUID } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import pg from "pg";
import { afterAll, beforeAll, expect, test } from "vitest";
import { createOrganization, createWorkingGroup } from "./admin";
import { importTestDrains } from "./drains-testing";
import { liveEventsChannel, notify } from "./notifications";
import {
  closeIdleRounds,
  getRoundDetail,
  getRoundTarget,
  getRunningRound,
  startRound,
  stopRound,
} from "./rounds";
import { drainCheckAnimals, drainChecks, rounds, transects, users } from "./schema";
import { createTestDatabase, type TestDatabase } from "./testing";
import { createTransect } from "./transects";
import { buildTestLine } from "./transects-testing";

let t: TestDatabase | undefined;
let organizationId: string;
let workingGroupId: string;
/** A drain route through R-1 and R-2, west to east. */
let noord: string;
/** A drain route 100 m north, without drains. */
let zuid: string;
let drainIds: Record<string, string>;

const M = 1 / 111195;
const LAT = 52.0365;

beforeAll(async () => {
  t = await createTestDatabase();
  const organization = await createOrganization(
    t.db,
    { name: "Rondes", adminEmail: "rounds-admin@example.test" },
    { kind: "system" },
  );
  organizationId = organization.id;
  workingGroupId = (
    await createWorkingGroup(
      t.db,
      {
        organizationId,
        name: "Noord",
        city: "Voorbeeldstad",
        coordinatorEmail: "rounds-coordinator@example.test",
      },
      { kind: "system" },
    )
  ).id;
  await importTestDrains(t.db, {
    organizationId,
    createdBy: organization.adminUserId,
    drains: [
      { municipalId: "R-1", longitude: 5.1725, latitude: LAT + 5 * M, type: "kolk" },
      { municipalId: "R-2", longitude: 5.1735, latitude: LAT + 5 * M },
      { municipalId: "R-9", longitude: 5.175, latitude: LAT + 300 * M },
    ],
  });
  const rows = await t.db.execute<{ id: string; municipal_id: string }>(
    sql`select id, municipal_id from drains where organization_id = ${organizationId}`,
  );
  drainIds = Object.fromEntries(rows.rows.map((r) => [r.municipal_id, r.id]));
  const along = [
    { longitude: 5.172, latitude: LAT },
    { longitude: 5.174, latitude: LAT },
  ];
  const route = (points: typeof along, ids: string[]) => ({
    waypoints: {
      type: "MultiPoint" as const,
      coordinates: [points[0]!, points.at(-1)!].map((p): [number, number] => [
        p.longitude,
        p.latitude,
      ]),
    },
    line: buildTestLine(points),
    drainIds: ids,
  });
  // Given in the wrong order: the transect puts them in walking order.
  noord = (
    await createTransect(
      t.db,
      {
        organizationId,
        workingGroupId,
        kind: "drain",
        name: "Rondje Noord",
        active: true,
        route: route(along, [drainIds["R-2"]!, drainIds["R-1"]!]),
      },
      { kind: "system" },
    )
  ).transectId;
  zuid = (
    await createTransect(
      t.db,
      {
        organizationId,
        workingGroupId,
        kind: "drain",
        name: "Stationsroute",
        active: true,
        route: route(
          along.map((p) => ({ ...p, latitude: p.latitude + 100 * M })),
          [],
        ),
      },
      { kind: "system" },
    )
  ).transectId;
});
afterAll(async () => {
  await t?.drop();
});

let people = 0;
async function newUser(): Promise<string> {
  const [user] = await t!.db
    .insert(users)
    .values({ name: "Loper", email: `rounds-${people++}@example.test` })
    .returning({ id: users.id });
  return user!.id;
}

const at = (iso: string) => new Date(iso);

function start(input: { userId: string; transectId?: string; startedAt: string; id?: string }) {
  return startRound(t!.db, {
    id: input.id ?? randomUUID(),
    userId: input.userId,
    transectId: input.transectId ?? noord,
    startedAt: at(input.startedAt),
    now: at(input.startedAt),
  });
}

async function started(input: Parameters<typeof start>[0]): Promise<string> {
  const result = await start(input);
  if (result.outcome !== "created") throw new Error(`Not created: ${result.outcome}`);
  return result.round.id;
}

const rowOf = async (id: string) => {
  const [row] = await t!.db.select().from(rounds).where(eq(rounds.id, id));
  return row!;
};

const setLastActivity = (id: string, iso: string) =>
  t!.db
    .update(rounds)
    .set({ lastActivityAt: at(iso) })
    .where(eq(rounds.id, id));

async function listen() {
  const listener = new pg.Client({ connectionString: t!.url });
  await listener.connect();
  const received: { type: string; organizationId?: string; transectId?: string }[] = [];
  listener.on("notification", (m) => received.push(JSON.parse(m.payload ?? "")));
  await listener.query(`LISTEN ${liveEventsChannel.name}`);
  let marker = 0;
  return {
    /** The events before a marker sent now, in arrival order. */
    async drain() {
      const beatAt = new Date(Date.UTC(2027, 3, 1, 12, 0, marker++)).toISOString();
      await t!.db.transaction((tx) =>
        notify(tx, liveEventsChannel, { type: "worker-heartbeat", beatAt }),
      );
      for (let i = 0; i < 100; i++) {
        const index = received.findIndex((e) => e.type === "worker-heartbeat");
        if (index >= 0) return received.splice(0, index + 1).slice(0, index);
        await new Promise((r) => setTimeout(r, 50));
      }
      throw new Error("marker did not arrive");
    },
    close: () => listener.end(),
  };
}

test("getRoundTarget gives the transect's organization, working group and kind, or null", async () => {
  expect(await getRoundTarget(t!.db, noord)).toEqual({
    organizationId,
    workingGroupId,
    kind: "drain",
  });
  expect(await getRoundTarget(t!.db, randomUUID())).toBeNull();
});

test("a new start ends the earlier round at its last activity, by the system", async () => {
  const userId = await newUser();
  const first = await started({ userId, startedAt: "2027-03-01T19:00:00Z" });
  await setLastActivity(first, "2027-03-01T19:10:00Z");
  const events = await listen();
  try {
    const result = await start({ userId, transectId: zuid, startedAt: "2027-03-01T19:30:00Z" });
    expect(result).toMatchObject({
      outcome: "created",
      round: {
        transectId: zuid,
        organizationId,
        userId,
        endedAt: null,
        endedBy: null,
        lastActivityAt: at("2027-03-01T19:30:00Z"),
      },
    });
    const earlier = await rowOf(first);
    expect(earlier.endedAt).toEqual(at("2027-03-01T19:10:00Z"));
    expect(earlier.endedBy).toBe("system");
    expect((await getRunningRound(t!.db, userId))?.id).toBe(
      result.outcome === "created" ? result.round.id : "",
    );
    expect(await events.drain()).toEqual([
      { type: "rounds-changed", organizationId, transectId: noord },
      { type: "rounds-changed", organizationId, transectId: zuid },
    ]);
  } finally {
    await events.close();
  }
});

test("starting the same ID twice is one round", async () => {
  const userId = await newUser();
  const id = randomUUID();
  const first = await start({ id, userId, startedAt: "2027-03-02T19:00:00Z" });
  expect(first.outcome).toBe("created");
  const events = await listen();
  try {
    // A resend with another moment and transect changes nothing.
    const second = await start({ id, userId, transectId: zuid, startedAt: "2027-03-02T19:05:00Z" });
    expect(second.outcome).toBe("existing");
    expect(second).toEqual({ ...first, outcome: "existing" });
    expect(await events.drain()).toEqual([]);
  } finally {
    await events.close();
  }
  const other = await newUser();
  expect(await start({ id, userId: other, startedAt: "2027-03-02T19:06:00Z" })).toEqual({
    outcome: "id_in_use",
  });
  const rows = await t!.db.select().from(rounds).where(eq(rounds.id, id));
  expect(rows).toHaveLength(1);
  expect(rows[0]!.userId).toBe(userId);
});

test("an unknown transect is transect_not_found; a regular one transect_not_walkable", async () => {
  const userId = await newUser();
  expect(
    await start({ userId, transectId: randomUUID(), startedAt: "2027-03-02T19:00:00Z" }),
  ).toEqual({ outcome: "transect_not_found" });
  const [noordRow] = await t!.db.select().from(transects).where(eq(transects.id, noord));
  const [regular] = await t!.db
    .insert(transects)
    .values({
      organizationId,
      workingGroupId,
      kind: "regular",
      name: "Paddenscherm",
      line: noordRow!.line,
      waypoints: noordRow!.waypoints,
      lengthM: noordRow!.lengthM,
      color: noordRow!.color,
    })
    .returning({ id: transects.id });
  expect(
    await start({ userId, transectId: regular!.id, startedAt: "2027-03-02T19:00:00Z" }),
  ).toEqual({ outcome: "transect_not_walkable" });
  expect(await getRunningRound(t!.db, userId)).toBeNull();
});

test("an inactive transect may be walked", async () => {
  const userId = await newUser();
  await t!.db.update(transects).set({ active: false }).where(eq(transects.id, zuid));
  try {
    const result = await start({ userId, transectId: zuid, startedAt: "2027-03-02T19:00:00Z" });
    expect(result.outcome).toBe("created");
  } finally {
    await t!.db.update(transects).set({ active: true }).where(eq(transects.id, zuid));
  }
});

test("stopping twice keeps the first endedAt", async () => {
  const userId = await newUser();
  const id = await started({ userId, startedAt: "2027-03-03T19:00:00Z" });
  const events = await listen();
  try {
    const first = await stopRound(t!.db, {
      roundId: id,
      userId,
      endedAt: at("2027-03-03T20:00:00Z"),
    });
    expect(first).toMatchObject({
      outcome: "stopped",
      round: { id, endedAt: at("2027-03-03T20:00:00Z"), endedBy: "person" },
    });
    const second = await stopRound(t!.db, {
      roundId: id,
      userId,
      endedAt: at("2027-03-03T20:05:00Z"),
    });
    expect(second).toMatchObject({
      outcome: "unchanged",
      round: { id, endedAt: at("2027-03-03T20:00:00Z"), endedBy: "person" },
    });
    expect(await events.drain()).toEqual([
      { type: "rounds-changed", organizationId, transectId: noord },
    ]);
  } finally {
    await events.close();
  }
  expect(await getRunningRound(t!.db, userId)).toBeNull();
});

test("stopping before the start is invalid_end; someone else's or an unknown round not_found", async () => {
  const userId = await newUser();
  const id = await started({ userId, startedAt: "2027-03-04T19:00:00Z" });
  expect(
    await stopRound(t!.db, { roundId: id, userId, endedAt: at("2027-03-04T18:59:59Z") }),
  ).toEqual({ outcome: "invalid_end" });
  const other = await newUser();
  expect(
    await stopRound(t!.db, { roundId: id, userId: other, endedAt: at("2027-03-04T20:00:00Z") }),
  ).toEqual({ outcome: "not_found" });
  expect(
    await stopRound(t!.db, { roundId: randomUUID(), userId, endedAt: at("2027-03-04T20:00:00Z") }),
  ).toEqual({ outcome: "not_found" });
  expect((await rowOf(id)).endedAt).toBeNull();
});

// The `now` of these two tests lies in 2020, before every other round of this file, so only the
// rounds made here are ever idle.
test("closeIdleRounds ends rounds idle over an hour at their last activity, and leaves the rest", async () => {
  const now = at("2020-03-01T21:00:00Z");
  const idle = await started({ userId: await newUser(), startedAt: "2020-03-01T19:00:00Z" });
  await setLastActivity(idle, "2020-03-01T19:59:59Z");
  const justAnHour = await started({ userId: await newUser(), startedAt: "2020-03-01T20:00:00Z" });
  const recent = await started({ userId: await newUser(), startedAt: "2020-03-01T20:30:00Z" });
  const stoppedUser = await newUser();
  const stopped = await started({ userId: stoppedUser, startedAt: "2020-03-01T18:00:00Z" });
  await stopRound(t!.db, {
    roundId: stopped,
    userId: stoppedUser,
    endedAt: at("2020-03-01T18:30:00Z"),
  });

  expect(await closeIdleRounds(t!.db, now)).toBe(1);

  expect(await rowOf(idle)).toMatchObject({
    endedAt: at("2020-03-01T19:59:59Z"),
    endedBy: "system",
  });
  expect(await rowOf(justAnHour)).toMatchObject({ endedAt: null, endedBy: null });
  expect(await rowOf(recent)).toMatchObject({ endedAt: null, endedBy: null });
  expect(await rowOf(stopped)).toMatchObject({
    endedAt: at("2020-03-01T18:30:00Z"),
    endedBy: "person",
  });
  expect(await closeIdleRounds(t!.db, now)).toBe(0);
  // Clean up: the next test counts its own events.
  expect(await closeIdleRounds(t!.db, at("2020-03-01T22:00:00Z"))).toBe(2);
});

test("closeIdleRounds sends rounds-changed once per transect", async () => {
  await started({ userId: await newUser(), startedAt: "2020-04-01T19:00:00Z" });
  await started({ userId: await newUser(), startedAt: "2020-04-01T19:01:00Z" });
  await started({ userId: await newUser(), transectId: zuid, startedAt: "2020-04-01T19:02:00Z" });
  const events = await listen();
  try {
    expect(await closeIdleRounds(t!.db, at("2020-04-01T21:00:00Z"))).toBe(3);
    const received = await events.drain();
    expect(received).toHaveLength(2);
    expect(received).toEqual(
      expect.arrayContaining([
        { type: "rounds-changed", organizationId, transectId: noord },
        { type: "rounds-changed", organizationId, transectId: zuid },
      ]),
    );
    // Nothing idle: nothing sent.
    expect(await closeIdleRounds(t!.db, at("2020-04-01T21:00:00Z"))).toBe(0);
    expect(await events.drain()).toEqual([]);
  } finally {
    await events.close();
  }
});

test("getRunningRound gives the user's running round with its transect's name, or null", async () => {
  const userId = await newUser();
  expect(await getRunningRound(t!.db, userId)).toBeNull();
  const id = await started({ userId, startedAt: "2027-03-05T19:00:00Z" });
  expect(await getRunningRound(t!.db, userId)).toEqual({
    id,
    organizationId,
    transectId: noord,
    transectName: "Rondje Noord",
    startedAt: "2027-03-05T19:00:00.000Z",
    endedAt: null,
    endedBy: null,
    lastActivityAt: "2027-03-05T19:00:00.000Z",
  });
});

test("getRoundDetail has the route's drains in walking order, the round's checks and its extra drains", async () => {
  const userId = await newUser();
  const id = await started({ userId, startedAt: "2027-03-06T19:00:00Z" });
  const checkOn = async (
    drain: string,
    observedAt: string,
    extra: Partial<typeof drainChecks.$inferInsert> = {},
  ) => {
    const checkId = randomUUID();
    await t!.db.insert(drainChecks).values({
      id: checkId,
      organizationId,
      drainId: drainIds[drain]!,
      roundId: id,
      userId,
      observedAt: at(observedAt),
      receivedAt: at("2027-03-06T19:30:00Z"),
      updatedAt: at("2027-03-06T19:30:00Z"),
      outcome: "empty",
      ...extra,
    });
    return checkId;
  };
  const second = await checkOn("R-2", "2027-03-06T19:10:00Z", {
    outcome: "animals",
    note: "Onder het rooster",
    location: { x: 5.1735, y: LAT + 5 * M },
    locationAccuracyM: 8,
    updatedAt: at("2027-03-06T19:40:00Z"),
  });
  await t!.db.insert(drainCheckAnimals).values({
    drainCheckId: second,
    kind: "unknown",
    condition: "alive",
    count: 2,
  });
  const first = await checkOn("R-9", "2027-03-06T19:05:00Z", {
    outcome: "failed",
    failureReason: "other",
    failureText: "Hek op slot",
  });
  // A removed check counts nowhere.
  await checkOn("R-1", "2027-03-06T19:20:00Z", {
    deletedAt: at("2027-03-06T19:45:00Z"),
    deletedBy: userId,
  });

  const detail = await getRoundDetail(t!.db, id);
  expect(detail).toMatchObject({
    userId,
    round: { id, transectId: noord, organizationId, startedAt: "2027-03-06T19:00:00.000Z" },
    transect: { id: noord, name: "Rondje Noord", line: { type: "LineString" } },
  });
  expect(detail!.transect.lengthM).toBeGreaterThan(100);
  expect(detail!.transect.color).toMatch(/^#/);
  expect(detail!.drains.map((d) => [d.municipalId, d.position])).toEqual([
    ["R-1", 1],
    ["R-2", 2],
  ]);
  expect(detail!.drains[0]).toMatchObject({
    id: drainIds["R-1"],
    type: "kolk",
    longitude: 5.1725,
  });
  expect(detail!.drains[0]!.latitude).toBeCloseTo(LAT + 5 * M, 9);
  expect(detail!.extraDrains).toEqual([
    expect.objectContaining({ id: drainIds["R-9"], municipalId: "R-9", position: null }),
  ]);
  expect(detail!.checks).toEqual([
    {
      id: first,
      drainId: drainIds["R-9"],
      roundId: id,
      observedAt: "2027-03-06T19:05:00.000Z",
      receivedAt: "2027-03-06T19:30:00.000Z",
      updatedAt: "2027-03-06T19:30:00.000Z",
      changed: false,
      outcome: "failed",
      failureReason: "other",
      failureText: "Hek op slot",
      note: null,
      animals: [],
      location: null,
      mayChangeUntil: "2027-03-07T19:30:00.000Z",
    },
    {
      id: second,
      drainId: drainIds["R-2"],
      roundId: id,
      observedAt: "2027-03-06T19:10:00.000Z",
      receivedAt: "2027-03-06T19:30:00.000Z",
      updatedAt: "2027-03-06T19:40:00.000Z",
      changed: true,
      outcome: "animals",
      failureReason: null,
      failureText: null,
      note: "Onder het rooster",
      animals: [{ kind: "unknown", condition: "alive", count: 2 }],
      location: { longitude: 5.1735, latitude: LAT + 5 * M, accuracyM: 8 },
      mayChangeUntil: "2027-03-07T19:30:00.000Z",
    },
  ]);
  expect(await getRoundDetail(t!.db, randomUUID())).toBeNull();
});
