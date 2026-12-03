import { randomUUID } from "node:crypto";
import {
  CHECK_CHANGE_WINDOW_MS,
  officialSpeciesIds,
  type CreateDrainCheckRequest,
} from "@padvinder/contracts";
import { eq, sql } from "drizzle-orm";
import pg from "pg";
import { afterAll, beforeAll, expect, test } from "vitest";
import { createOrganization, createWorkingGroup } from "./admin";
import {
  changeDrainCheck,
  getDrainCheckTarget,
  getOwnDrainCheck,
  recordDrainCheck,
  removeDrainCheck,
  toDrainCheck,
} from "./drain-checks";
import { importTestDrains } from "./drains-testing";
import { liveEventsChannel, notify } from "./notifications";
import { startRound, stopRound } from "./rounds";
import { drainCheckAnimals, drainChecks, rounds, users } from "./schema";
import { createTestDatabase, type TestDatabase } from "./testing";
import { createTransect } from "./transects";
import { buildTestLine } from "./transects-testing";

let t: TestDatabase | undefined;
let organizationId: string;
let otherOrganizationId: string;
let noord: string;
let drainIds: Record<string, string>;

const M = 1 / 111195;
const LAT = 52.0465;
const pad = officialSpeciesIds.gewonePad;

beforeAll(async () => {
  t = await createTestDatabase();
  const organization = await createOrganization(
    t.db,
    { name: "Controles", adminEmail: "checks-admin@example.test" },
    { kind: "system" },
  );
  organizationId = organization.id;
  const other = await createOrganization(
    t.db,
    { name: "Controles Andere", adminEmail: "checks-other-admin@example.test" },
    { kind: "system" },
  );
  otherOrganizationId = other.id;
  const workingGroupId = (
    await createWorkingGroup(
      t.db,
      {
        organizationId,
        name: "Noord",
        city: "Voorbeeldstad",
        coordinatorEmail: "checks-coordinator@example.test",
      },
      { kind: "system" },
    )
  ).id;
  await importTestDrains(t.db, {
    organizationId,
    createdBy: organization.adminUserId,
    drains: [
      { municipalId: "C-1", longitude: 5.1725, latitude: LAT + 5 * M },
      { municipalId: "C-2", longitude: 5.1735, latitude: LAT + 5 * M },
    ],
  });
  await importTestDrains(t.db, {
    organizationId: otherOrganizationId,
    createdBy: other.adminUserId,
    drains: [{ municipalId: "X-1", longitude: 5.18, latitude: LAT }],
  });
  const rows = await t.db.execute<{ id: string; municipal_id: string }>(
    sql`select id, municipal_id from drains`,
  );
  drainIds = Object.fromEntries(rows.rows.map((r) => [r.municipal_id, r.id]));
  const along = [
    { longitude: 5.172, latitude: LAT },
    { longitude: 5.174, latitude: LAT },
  ];
  noord = (
    await createTransect(
      t.db,
      {
        organizationId,
        workingGroupId,
        kind: "drain",
        name: "Rondje Noord",
        active: true,
        route: {
          waypoints: {
            type: "MultiPoint",
            coordinates: along.map((p): [number, number] => [p.longitude, p.latitude]),
          },
          line: buildTestLine(along),
          drainIds: [drainIds["C-1"]!, drainIds["C-2"]!],
        },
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
    .values({ name: "Controleur", email: `checks-${people++}@example.test` })
    .returning({ id: users.id });
  return user!.id;
}

const at = (iso: string) => new Date(iso);

function checkBody(overrides: Partial<CreateDrainCheckRequest> = {}): CreateDrainCheckRequest {
  return {
    id: randomUUID(),
    drainId: drainIds["C-1"]!,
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
}

function record(userId: string, overrides: Partial<CreateDrainCheckRequest> = {}, now?: string) {
  const body = checkBody(overrides);
  return recordDrainCheck(t!.db, { ...body, userId, now: at(now ?? body.observedAt) });
}

async function recorded(
  userId: string,
  overrides: Partial<CreateDrainCheckRequest> = {},
  now?: string,
): Promise<string> {
  const result = await record(userId, overrides, now);
  if (result.outcome !== "created") throw new Error(`Not created: ${result.outcome}`);
  return result.check.id;
}

async function startedRound(userId: string, startedAt: string): Promise<string> {
  const result = await startRound(t!.db, {
    id: randomUUID(),
    userId,
    transectId: noord,
    startedAt: at(startedAt),
    now: at(startedAt),
  });
  if (result.outcome !== "created") throw new Error(`Not created: ${result.outcome}`);
  return result.round.id;
}

const roundOf = async (id: string) => {
  const [row] = await t!.db.select().from(rounds).where(eq(rounds.id, id));
  return row!;
};
const checkRowOf = async (id: string) => {
  const [row] = await t!.db.select().from(drainChecks).where(eq(drainChecks.id, id));
  return row!;
};

async function listen() {
  const listener = new pg.Client({ connectionString: t!.url });
  await listener.connect();
  const received: { type: string; organizationId?: string; drainId?: string }[] = [];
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

const changedEvent = (drain = "C-1") => ({
  type: "drain-checks-changed",
  organizationId,
  drainId: drainIds[drain],
});

test("getDrainCheckTarget gives the drain's organization, or null", async () => {
  expect(await getDrainCheckTarget(t!.db, drainIds["C-1"]!)).toEqual({ organizationId });
  expect(await getDrainCheckTarget(t!.db, drainIds["X-1"]!)).toEqual({
    organizationId: otherOrganizationId,
  });
  expect(await getDrainCheckTarget(t!.db, randomUUID())).toBeNull();
});

test("a new check is stored with its animals and position, and sends drain-checks-changed", async () => {
  const userId = await newUser();
  const events = await listen();
  try {
    const result = await record(
      userId,
      {
        outcome: "animals",
        note: "Bij de bushalte",
        location: { longitude: 5.1726, latitude: LAT + 5 * M, accuracyM: 8 },
        animals: [
          { kind: "species", speciesId: pad, condition: "alive", count: 3 },
          { kind: "unknown", condition: "dead", count: 1 },
          { kind: "other", otherName: "spitsmuis", condition: "dead", count: 2 },
        ],
      },
      "2027-03-01T19:00:30Z",
    );
    expect(result).toMatchObject({
      outcome: "created",
      check: {
        organizationId,
        drainId: drainIds["C-1"],
        roundId: null,
        userId,
        observedAt: at("2027-03-01T19:00:00Z"),
        receivedAt: at("2027-03-01T19:00:30Z"),
        updatedAt: at("2027-03-01T19:00:30Z"),
        changed: false,
        outcome: "animals",
        note: "Bij de bushalte",
        location: { longitude: 5.1726, latitude: LAT + 5 * M, accuracyM: 8 },
        animals: [
          { kind: "species", speciesId: pad, condition: "alive", count: 3 },
          { kind: "unknown", condition: "dead", count: 1 },
          { kind: "other", otherName: "spitsmuis", condition: "dead", count: 2 },
        ],
        deletedAt: null,
      },
    });
    expect(await events.drain()).toEqual([changedEvent()]);
  } finally {
    await events.close();
  }
});

test("an empty check is a row like any other, with no animals", async () => {
  const userId = await newUser();
  const id = await recorded(userId);
  expect(await checkRowOf(id)).toMatchObject({ outcome: "empty", location: null });
  expect(
    await t!.db.select().from(drainCheckAnimals).where(eq(drainCheckAnimals.drainCheckId, id)),
  ).toEqual([]);
});

test("the same ID twice is one check; another person's ID is id_in_use", async () => {
  const userId = await newUser();
  const body = checkBody({ note: "eerste" });
  const first = await recordDrainCheck(t!.db, { ...body, userId, now: at(body.observedAt) });
  const events = await listen();
  try {
    const second = await recordDrainCheck(t!.db, {
      ...body,
      note: "tweede",
      userId,
      now: at("2027-03-01T19:05:00Z"),
    });
    expect(second).toEqual({ ...first, outcome: "existing" });
    expect(
      await recordDrainCheck(t!.db, { ...body, userId: await newUser(), now: at(body.observedAt) }),
    ).toEqual({ outcome: "id_in_use" });
    expect(await events.drain()).toEqual([]);
  } finally {
    await events.close();
  }
  expect(await t!.db.select().from(drainChecks).where(eq(drainChecks.id, body.id))).toHaveLength(1);
});

test("an unknown drain is drain_not_found", async () => {
  expect(await record(await newUser(), { drainId: randomUUID() })).toEqual({
    outcome: "drain_not_found",
  });
});

test("a round the server does not know, someone else's, or of another organization is refused", async () => {
  const userId = await newUser();
  expect(await record(userId, { roundId: randomUUID() })).toEqual({ outcome: "round_unknown" });
  const othersRound = await startedRound(await newUser(), "2027-03-01T18:00:00Z");
  expect(await record(userId, { roundId: othersRound })).toEqual({ outcome: "round_not_own" });
  const ownRound = await startedRound(userId, "2027-03-01T18:00:00Z");
  expect(await record(userId, { roundId: ownRound, drainId: drainIds["X-1"] })).toEqual({
    outcome: "drain_outside_round",
  });
  expect(await t!.db.select().from(drainChecks).where(eq(drainChecks.userId, userId))).toEqual([]);
});

test("a check in a running round moves its last activity forward, never back", async () => {
  const userId = await newUser();
  const roundId = await startedRound(userId, "2027-03-02T19:00:00Z");
  await recorded(userId, { roundId, observedAt: "2027-03-02T19:20:00.000Z" });
  expect((await roundOf(roundId)).lastActivityAt).toEqual(at("2027-03-02T19:20:00Z"));
  // A check that waited in the queue arrives late with an earlier moment.
  await recorded(userId, { roundId, observedAt: "2027-03-02T19:10:00.000Z" }, "2027-03-02T19:21Z");
  expect(await roundOf(roundId)).toMatchObject({
    lastActivityAt: at("2027-03-02T19:20:00Z"),
    endedAt: null,
  });
  // The drain is not on the route: still the round's.
  await recorded(userId, {
    roundId,
    drainId: drainIds["C-2"],
    observedAt: "2027-03-02T19:25:00.000Z",
  });
  expect((await roundOf(roundId)).lastActivityAt).toEqual(at("2027-03-02T19:25:00Z"));
});

test("a check after its round was closed joins it and leaves it closed", async () => {
  const userId = await newUser();
  const roundId = await startedRound(userId, "2027-03-03T19:00:00Z");
  await t!.db
    .update(rounds)
    .set({ endedAt: at("2027-03-03T19:00:00Z"), endedBy: "system" })
    .where(eq(rounds.id, roundId));
  const id = await recorded(userId, { roundId, observedAt: "2027-03-03T20:30:00.000Z" });
  expect((await checkRowOf(id)).roundId).toBe(roundId);
  expect(await roundOf(roundId)).toMatchObject({
    endedAt: at("2027-03-03T19:00:00Z"),
    endedBy: "system",
    lastActivityAt: at("2027-03-03T19:00:00Z"),
  });
  // Stopped by the person: the same.
  const stopped = await startedRound(userId, "2027-03-04T19:00:00Z");
  await stopRound(t!.db, { roundId: stopped, userId, endedAt: at("2027-03-04T19:30:00Z") });
  await recorded(userId, { roundId: stopped, observedAt: "2027-03-04T19:29:00.000Z" });
  expect(await roundOf(stopped)).toMatchObject({
    endedAt: at("2027-03-04T19:30:00Z"),
    endedBy: "person",
  });
});

test("toDrainCheck allows a change until 24 hours after the check arrived", async () => {
  const userId = await newUser();
  const result = await record(userId, {}, "2027-03-01T19:01:00Z");
  if (result.outcome !== "created") throw new Error(result.outcome);
  expect(toDrainCheck(result.check, at("2027-03-05T00:00:00Z")).mayChangeUntil).toBe(
    new Date(at("2027-03-01T19:01:00Z").getTime() + CHECK_CHANGE_WINDOW_MS).toISOString(),
  );
});

test("a change merges the fields it sends; the same change twice is unchanged", async () => {
  const userId = await newUser();
  const id = await recorded(userId, {
    outcome: "animals",
    animals: [{ kind: "species", speciesId: pad, condition: "alive", count: 2 }],
  });
  const now = at("2027-03-01T20:00:00Z");
  const events = await listen();
  try {
    const first = await changeDrainCheck(t!.db, {
      checkId: id,
      userId,
      now,
      change: { note: "Deksel zat los" },
    });
    expect(first).toMatchObject({
      outcome: "changed",
      check: {
        note: "Deksel zat los",
        outcome: "animals",
        animals: [{ kind: "species", speciesId: pad, condition: "alive", count: 2 }],
        updatedAt: now,
        changed: true,
      },
    });
    const second = await changeDrainCheck(t!.db, {
      checkId: id,
      userId,
      now: at("2027-03-01T20:05:00Z"),
      change: { note: "Deksel zat los" },
    });
    expect(second).toMatchObject({ outcome: "unchanged", check: { updatedAt: now } });
    expect(await events.drain()).toEqual([changedEvent()]);

    const replaced = await changeDrainCheck(t!.db, {
      checkId: id,
      userId,
      now: at("2027-03-01T20:10:00Z"),
      change: {
        animals: [
          { kind: "species", speciesId: pad, condition: "dead", count: 1 },
          { kind: "unknown", condition: "alive", count: 4 },
        ],
      },
    });
    expect(replaced).toMatchObject({
      outcome: "changed",
      check: {
        note: "Deksel zat los",
        animals: [
          { kind: "species", speciesId: pad, condition: "dead", count: 1 },
          { kind: "unknown", condition: "alive", count: 4 },
        ],
      },
    });
    const emptied = await changeDrainCheck(t!.db, {
      checkId: id,
      userId,
      now: at("2027-03-01T20:15:00Z"),
      change: { outcome: "failed", failureReason: "other", failureText: "Hek", animals: [] },
    });
    expect(emptied).toMatchObject({
      outcome: "changed",
      check: { outcome: "failed", failureReason: "other", failureText: "Hek", animals: [] },
    });
    expect(await events.drain()).toEqual([changedEvent(), changedEvent()]);
  } finally {
    await events.close();
  }
  expect(
    await t!.db.select().from(drainCheckAnimals).where(eq(drainCheckAnimals.drainCheckId, id)),
  ).toEqual([]);
});

test("a change whose merged check breaks a rule is invalid at that field and changes nothing", async () => {
  const userId = await newUser();
  const id = await recorded(userId, {
    outcome: "animals",
    animals: [{ kind: "unknown", condition: "alive", count: 1 }],
  });
  const before = await checkRowOf(id);
  const now = at("2027-03-01T20:00:00Z");
  expect(
    await changeDrainCheck(t!.db, { checkId: id, userId, now, change: { outcome: "empty" } }),
  ).toEqual({ outcome: "invalid", issues: [expect.objectContaining({ path: "animals" })] });
  expect(
    await changeDrainCheck(t!.db, {
      checkId: id,
      userId,
      now,
      change: {
        animals: [
          { kind: "unknown", condition: "alive", count: 1 },
          { kind: "species", speciesId: randomUUID(), condition: "dead", count: 1 },
        ],
      },
    }),
  ).toEqual({
    outcome: "invalid",
    issues: [expect.objectContaining({ path: "animals.1.speciesId" })],
  });
  expect(await checkRowOf(id)).toEqual(before);
});

test("a change after 24 hours is locked; someone else's or a removed check is not_found", async () => {
  const userId = await newUser();
  const id = await recorded(userId, {}, "2027-03-01T19:00:00Z");
  const change = { note: "later" };
  expect(
    await changeDrainCheck(t!.db, {
      checkId: id,
      userId,
      now: new Date(at("2027-03-01T19:00:00Z").getTime() + CHECK_CHANGE_WINDOW_MS + 1),
      change,
    }),
  ).toEqual({ outcome: "locked" });
  const now = at("2027-03-01T20:00:00Z");
  expect(
    await changeDrainCheck(t!.db, { checkId: id, userId: await newUser(), now, change }),
  ).toEqual({ outcome: "not_found" });
  expect(await changeDrainCheck(t!.db, { checkId: randomUUID(), userId, now, change })).toEqual({
    outcome: "not_found",
  });
  expect(await removeDrainCheck(t!.db, { checkId: id, userId, now })).toBe("removed");
  expect(await changeDrainCheck(t!.db, { checkId: id, userId, now, change })).toEqual({
    outcome: "not_found",
  });
  expect((await checkRowOf(id)).note).toBeNull();
});

test("removing twice is removed then unchanged, also after 24 hours; it sends one event", async () => {
  const userId = await newUser();
  const id = await recorded(userId, { drainId: drainIds["C-2"] });
  const now = at("2027-03-01T20:00:00Z");
  const events = await listen();
  try {
    expect(await removeDrainCheck(t!.db, { checkId: id, userId: await newUser(), now })).toBe(
      "not_found",
    );
    expect(await removeDrainCheck(t!.db, { checkId: id, userId, now })).toBe("removed");
    expect(await removeDrainCheck(t!.db, { checkId: id, userId, now })).toBe("unchanged");
    expect(
      await removeDrainCheck(t!.db, { checkId: id, userId, now: at("2027-03-10T20:00:00Z") }),
    ).toBe("unchanged");
    expect(await events.drain()).toEqual([changedEvent("C-2")]);
  } finally {
    await events.close();
  }
  expect(await checkRowOf(id)).toMatchObject({ deletedAt: now, deletedBy: userId });
  expect(await getOwnDrainCheck(t!.db, { checkId: id, userId })).toBeNull();

  const late = await recorded(userId, {}, "2027-03-01T19:00:00Z");
  expect(
    await removeDrainCheck(t!.db, { checkId: late, userId, now: at("2027-03-02T19:00:00.001Z") }),
  ).toBe("locked");
  expect((await checkRowOf(late)).deletedAt).toBeNull();
});

test("getOwnDrainCheck gives only one's own check", async () => {
  const userId = await newUser();
  const id = await recorded(userId);
  expect(await getOwnDrainCheck(t!.db, { checkId: id, userId })).toMatchObject({ id, userId });
  expect(await getOwnDrainCheck(t!.db, { checkId: id, userId: await newUser() })).toBeNull();
});
