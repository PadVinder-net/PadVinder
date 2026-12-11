import { drainChecks, drains, recordDrainCheck, rounds, users } from "@padvinder/db";
import { eq } from "drizzle-orm";
import { v7 as uuidv7 } from "uuid";
import { afterAll, beforeAll, expect, test } from "vitest";
import { createCast, expectStatuses, type Cast, type CastMember } from "../testing/cast";
import { createTestApp, type TestApp } from "../testing/login";
import { createCastTransects } from "../testing/transects";

let ctx: TestApp;
let cast: Cast;
/** Rondje Noord, the drain route of `cast.workingGroup`, through T-1, T-2 and T-10. */
let noord: string;
/** Stationsroute, the drain route of `cast.otherGroup`, without drains. */
let station: string;

beforeAll(async () => {
  ctx = await createTestApp();
  cast = await createCast(ctx);
  ({ transectId: noord, otherGroupTransectId: station } = await createCastTransects(ctx, cast));
});
afterAll(() => ctx.close());

const get = (url: string, headers: Record<string, string>) =>
  ctx.app.inject({ url: `/api${url}`, headers });
const headersOf = (member: CastMember) => cast.members[member].headers;

async function drainIdOf(municipalId: string): Promise<string> {
  const [row] = await ctx.t.db
    .select({ id: drains.id })
    .from(drains)
    .where(eq(drains.municipalId, municipalId));
  return row!.id;
}

/** A round written past the API, so its moments and its end are the test's to choose. */
async function insertRound(input: {
  transectId: string;
  member: CastMember;
  startedAt: Date;
  endedAt?: Date;
  endedBy?: "person" | "system";
}): Promise<string> {
  const id = uuidv7();
  await ctx.t.db.insert(rounds).values({
    id,
    organizationId: cast.organization.id,
    transectId: input.transectId,
    userId: cast.members[input.member].userId,
    startedAt: input.startedAt,
    endedAt: input.endedAt ?? null,
    endedBy: input.endedBy ?? null,
    lastActivityAt: input.endedAt ?? input.startedAt,
  });
  return id;
}

async function checkIn(
  roundId: string,
  member: CastMember,
  drainId: string,
  outcome: "empty" | "failed",
): Promise<string> {
  const id = uuidv7();
  const observedAt = new Date();
  const result = await recordDrainCheck(ctx.t.db, {
    id,
    drainId,
    roundId,
    observedAt: observedAt.toISOString(),
    location: null,
    outcome,
    failureReason: outcome === "failed" ? "grate_stuck" : null,
    failureText: null,
    note: null,
    animals: [],
    userId: cast.members[member].userId,
    now: observedAt,
  });
  expect(result.outcome).toBe("created");
  return id;
}

test("who may read a route's rounds", () =>
  expectStatuses(
    cast,
    {
      platformAdmin: 200,
      platformAdminUnconfirmed: 200,
      organizationAdmin: 200,
      organizationAdminUnconfirmed: 200,
      coordinator: 200,
      volunteer: 403,
      volunteerOtherGroup: 403,
      coordinatorOtherOrganization: 404,
      organizationAdminOtherOrganization: 404,
      applicant: 404,
      anonymous: 401,
    },
    (h) => get(`/transects/${noord}/rounds`, h),
  ));

test("the rounds of an unknown transect are 404, also for a platform admin", async () => {
  const res = await get(`/transects/${uuidv7()}/rounds`, headersOf("platformAdmin"));
  expect(res.statusCode).toBe(404);
});

test("rounds newest first, running ones included, with their counts and how they ended", async () => {
  const [t1, t2, t10] = await Promise.all(["T-1", "T-2", "T-10"].map(drainIdOf));
  const base = Date.now();
  const hoursAgo = (n: number) => new Date(base - n * 3_600_000);
  const closed = await insertRound({
    transectId: noord,
    member: "volunteer",
    startedAt: hoursAgo(5),
    endedAt: hoursAgo(4),
    endedBy: "system",
  });
  const stopped = await insertRound({
    transectId: noord,
    member: "coordinator",
    startedAt: hoursAgo(3),
    endedAt: hoursAgo(2),
    endedBy: "person",
  });
  const running = await insertRound({
    transectId: noord,
    member: "volunteer",
    startedAt: hoursAgo(1),
  });
  // Another route's round is not listed.
  await insertRound({ transectId: station, member: "volunteerOtherGroup", startedAt: hoursAgo(1) });

  await checkIn(stopped, "coordinator", t1!, "empty");
  await checkIn(stopped, "coordinator", t2!, "failed");
  // T-2 again in the same round: one drain, two failed checks.
  await checkIn(stopped, "coordinator", t2!, "failed");
  const removed = await checkIn(stopped, "coordinator", t10!, "empty");
  await ctx.t.db
    .update(drainChecks)
    .set({ deletedAt: new Date(), deletedBy: cast.members.coordinator.userId })
    .where(eq(drainChecks.id, removed));

  const res = await get(`/transects/${noord}/rounds`, headersOf("coordinator"));
  expect(res.statusCode).toBe(200);
  const body = res.json();
  expect(body.nextCursor).toBeNull();
  expect(body.rounds).toEqual([
    {
      id: running,
      startedAt: hoursAgo(1).toISOString(),
      endedAt: null,
      endedBy: null,
      person: { kind: "named", name: "Cast volunteer" },
      drainCount: 0,
      failedCount: 0,
    },
    {
      id: stopped,
      startedAt: hoursAgo(3).toISOString(),
      endedAt: hoursAgo(2).toISOString(),
      endedBy: "person",
      person: { kind: "named", name: "Cast coordinator" },
      drainCount: 2,
      failedCount: 2,
    },
    {
      id: closed,
      startedAt: hoursAgo(5).toISOString(),
      endedAt: hoursAgo(4).toISOString(),
      endedBy: "system",
      person: { kind: "named", name: "Cast volunteer" },
      drainCount: 0,
      failedCount: 0,
    },
  ]);
});

test("the raw JSON names only people the viewer may see", async () => {
  const id = await insertRound({
    transectId: noord,
    member: "volunteerOtherGroup",
    startedAt: new Date(Date.now() - 30 * 60_000),
    endedAt: new Date(Date.now() - 20 * 60_000),
    endedBy: "person",
  });
  const personIn = async (member: CastMember) => {
    const res = await get(`/transects/${noord}/rounds`, headersOf(member));
    expect(res.statusCode).toBe(200);
    expect(res.body).not.toContain("@");
    expect(res.body).not.toContain(cast.members.volunteerOtherGroup.userId);
    return res.json().rounds.find((round: { id: string }) => round.id === id).person;
  };
  expect(await personIn("coordinator")).toEqual({
    kind: "memberOf",
    workingGroupName: "Cast Andere werkgroep",
  });
  // Without a passkey confirmation an admin sees names as a member would.
  expect(await personIn("organizationAdminUnconfirmed")).toEqual({
    kind: "memberOf",
    workingGroupName: "Cast Andere werkgroep",
  });
  expect(await personIn("organizationAdmin")).toEqual({
    kind: "named",
    name: "Cast volunteerOtherGroup",
  });
});

test("a deleted account shows as one", async () => {
  const [user] = await ctx.t.db
    .insert(users)
    .values({ name: "Weg", email: `weg-${uuidv7()}@example.test`, deletedAt: new Date() })
    .returning({ id: users.id });
  const id = uuidv7();
  await ctx.t.db.insert(rounds).values({
    id,
    organizationId: cast.organization.id,
    transectId: station,
    userId: user!.id,
    startedAt: new Date(Date.now() - 50 * 60_000),
    endedAt: new Date(Date.now() - 40 * 60_000),
    endedBy: "person",
    lastActivityAt: new Date(Date.now() - 40 * 60_000),
  });
  const res = await get(`/transects/${station}/rounds`, headersOf("organizationAdmin"));
  const round = res.json().rounds.find((r: { id: string }) => r.id === id);
  expect(round.person).toEqual({ kind: "deletedAccount" });
});

test("pages of 50 by a cursor: the second page continues exactly; a bad cursor is 400", async () => {
  // 51 rounds in 2025, older than every other round on the route; the 50th and 51st share their start.
  const route = station;
  const starts = Array.from(
    { length: 51 },
    (_, i) => new Date(Date.UTC(2025, 2, 1, 19, 0) - i * 60_000),
  );
  starts[50] = starts[49]!;
  const ids: string[] = [];
  for (const startedAt of starts) {
    ids.push(
      await insertRound({
        transectId: route,
        member: "volunteer",
        startedAt,
        endedAt: new Date(startedAt.getTime() + 30_000),
        endedBy: "person",
      }),
    );
  }

  const listed: string[] = [];
  let cursor: string | null = null;
  let pages = 0;
  do {
    const query: string = cursor ? `?cursor=${encodeURIComponent(cursor)}` : "";
    const res = await get(`/transects/${route}/rounds${query}`, headersOf("coordinator"));
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.rounds.length).toBeLessThanOrEqual(50);
    listed.push(...body.rounds.map((round: { id: string }) => round.id));
    cursor = body.nextCursor;
    pages += 1;
  } while (cursor !== null);
  expect(pages).toBeGreaterThan(1);
  // Equal moments go by ID, newest first: the later UUIDv7 of the pair comes first.
  const expected = ids.slice(0, 49).concat([ids[50]!, ids[49]!]);
  const ours = listed.filter((id) => ids.includes(id));
  expect(ours).toEqual(expected);

  for (const bad of ["x", "2025-03-01T18:11:00.000Z_" + ids[0]]) {
    const res = await get(
      `/transects/${route}/rounds?cursor=${encodeURIComponent(bad)}`,
      headersOf("coordinator"),
    );
    expect(res.statusCode).toBe(400);
  }
});
