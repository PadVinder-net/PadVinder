import {
  CHECK_CHANGE_WINDOW_MS,
  officialSpeciesIds,
  SAFETY_TEST,
  seasonOf,
} from "@padvinder/contracts";
import {
  drainCheckAnimals,
  drainChecks,
  drains,
  recordDrainCheck,
  recordSafetyClearance,
  rounds,
  safetyClearances,
  workingGroupMemberships,
} from "@padvinder/db";
import { and, eq, inArray } from "drizzle-orm";
import { v7 as uuidv7 } from "uuid";
import { afterAll, beforeAll, expect, test } from "vitest";
import { createCast, expectStatuses, type Cast, type CastMember } from "../testing/cast";
import { createTestApp, type TestApp } from "../testing/login";
import { createCastTransects } from "../testing/transects";

let ctx: TestApp;
let cast: Cast;
/** Rondje Noord, the drain route of `cast.workingGroup`, through T-1, T-2 and T-10. */
let noord: string;
/** T-1 of `cast.organization`. */
let t1: string;
/** F-1 of `cast.otherOrganization`. */
let f1: string;

const pad = officialSpeciesIds.gewonePad;

/** Gives every cast member a clearance for this season. */
async function clearCast(): Promise<void> {
  for (const member of Object.values(cast.members)) {
    await recordSafetyClearance(ctx.t.db, {
      id: uuidv7(),
      userId: member.userId,
      testVersion: SAFETY_TEST.version,
      passedAt: new Date(),
      now: new Date(),
    });
  }
}

const castIds = () => Object.values(cast.members).map((member) => member.userId);

const removeClearances = (userIds: string[]) =>
  ctx.t.db.delete(safetyClearances).where(inArray(safetyClearances.userId, userIds));

async function drainIdOf(municipalId: string): Promise<string> {
  const [row] = await ctx.t.db
    .select({ id: drains.id })
    .from(drains)
    .where(eq(drains.municipalId, municipalId));
  return row!.id;
}

beforeAll(async () => {
  ctx = await createTestApp();
  cast = await createCast(ctx);
  ({ transectId: noord } = await createCastTransects(ctx, cast));
  t1 = await drainIdOf("T-1");
  f1 = await drainIdOf("F-1");
  await clearCast();
});
afterAll(() => ctx.close());

const inject = (
  method: "GET" | "POST" | "PATCH" | "DELETE",
  url: string,
  headers: Record<string, string>,
  payload?: object,
) => ctx.app.inject({ method, url: `/api${url}`, headers, payload });
const post = (url: string, payload: object, headers: Record<string, string>) =>
  inject("POST", url, headers, payload);
const headersOf = (member: CastMember) => cast.members[member].headers;
const now = () => new Date().toISOString();
const checkBody = (overrides: Record<string, unknown> = {}) => ({
  id: uuidv7(),
  drainId: t1,
  roundId: null,
  observedAt: now(),
  location: null,
  outcome: "empty",
  failureReason: null,
  failureText: null,
  note: null,
  animals: [],
  ...overrides,
});

/** Records a check as `member` and returns its ID. */
async function recorded(
  member: CastMember,
  overrides: Record<string, unknown> = {},
): Promise<string> {
  const body = checkBody(overrides);
  const res = await post("/drain-checks", body, headersOf(member));
  expect(res.statusCode).toBe(201);
  return body.id;
}

async function startedRound(member: CastMember, startedAt = now()): Promise<string> {
  const id = uuidv7();
  const res = await post("/rounds", { id, transectId: noord, startedAt }, headersOf(member));
  expect(res.statusCode).toBe(201);
  return id;
}

const roundOf = async (id: string) => {
  const [row] = await ctx.t.db.select().from(rounds).where(eq(rounds.id, id));
  return row!;
};

test("who may record a check of T-1", () =>
  expectStatuses(
    cast,
    {
      platformAdmin: 404,
      platformAdminUnconfirmed: 404,
      organizationAdmin: 201,
      organizationAdminUnconfirmed: 201,
      coordinator: 201,
      volunteer: 201,
      volunteerOtherGroup: 201,
      coordinatorOtherOrganization: 404,
      organizationAdminOtherOrganization: 404,
      applicant: 404,
      anonymous: 401,
    },
    (h) => post("/drain-checks", checkBody(), h),
  ));

test("without a clearance: safety_test_required for the same members", async () => {
  await removeClearances(castIds());
  try {
    await expectStatuses(
      cast,
      {
        platformAdmin: 404,
        platformAdminUnconfirmed: 404,
        organizationAdmin: "safety_test_required",
        organizationAdminUnconfirmed: "safety_test_required",
        coordinator: "safety_test_required",
        volunteer: "safety_test_required",
        volunteerOtherGroup: "safety_test_required",
        coordinatorOtherOrganization: 404,
        organizationAdminOtherOrganization: 404,
        applicant: 404,
        anonymous: 401,
      },
      (h) => post("/drain-checks", checkBody(), h),
    );
  } finally {
    await clearCast();
  }
});

test("the same check twice is one record; someone else's ID is 409", async () => {
  const observedAt = new Date(Date.now() - 60_000).toISOString();
  const body = checkBody({
    observedAt,
    outcome: "animals",
    note: "Onder het rooster",
    location: { longitude: 5.171, latitude: 52.031, accuracyM: 6.5 },
    animals: [
      { kind: "species", speciesId: pad, condition: "alive", count: 2 },
      { kind: "other", otherName: "  Grote  MUIS ", condition: "dead", count: 1 },
    ],
  });
  const first = await post("/drain-checks", body, headersOf("volunteer"));
  expect(first.statusCode).toBe(201);
  const created = first.json();
  expect(created).toMatchObject({
    id: body.id,
    drainId: t1,
    roundId: null,
    observedAt,
    changed: false,
    outcome: "animals",
    failureReason: null,
    failureText: null,
    note: "Onder het rooster",
    location: { longitude: 5.171, latitude: 52.031, accuracyM: 6.5 },
    animals: [
      { kind: "species", speciesId: pad, condition: "alive", count: 2 },
      { kind: "other", otherName: "grote muis", condition: "dead", count: 1 },
    ],
  });
  expect(created.updatedAt).toBe(created.receivedAt);
  expect(created.mayChangeUntil).toBe(
    new Date(new Date(created.receivedAt).getTime() + 24 * 60 * 60_000).toISOString(),
  );
  // Never the maker's ID in the answer.
  expect(first.body).not.toContain(cast.members.volunteer.userId);

  const second = await post("/drain-checks", { ...body, note: "anders" }, headersOf("volunteer"));
  expect(second.statusCode).toBe(200);
  expect(second.json()).toEqual(created);
  expect(await ctx.t.db.select().from(drainChecks).where(eq(drainChecks.id, body.id))).toHaveLength(
    1,
  );

  const taken = await post("/drain-checks", body, headersOf("coordinator"));
  expect(taken.statusCode).toBe(409);
  expect(taken.json()).toMatchObject({ code: "id_in_use" });
});

test("a resend answers the stored check even without a clearance now", async () => {
  const body = checkBody();
  expect((await post("/drain-checks", body, headersOf("coordinator"))).statusCode).toBe(201);
  await removeClearances([cast.members.coordinator.userId]);
  try {
    const resend = await post("/drain-checks", body, headersOf("coordinator"));
    expect(resend.statusCode).toBe(200);
    expect(resend.json()).toMatchObject({ id: body.id, drainId: t1 });
  } finally {
    await clearCast();
  }
});

test("a resend answers the stored check after the person lost their membership", async () => {
  const body = checkBody();
  expect((await post("/drain-checks", body, headersOf("volunteerOtherGroup"))).statusCode).toBe(
    201,
  );
  const userId = cast.members.volunteerOtherGroup.userId;
  await ctx.t.db.delete(workingGroupMemberships).where(eq(workingGroupMemberships.userId, userId));
  try {
    expect(
      (await post("/drain-checks", checkBody(), headersOf("volunteerOtherGroup"))).statusCode,
    ).toBe(404);
    const resend = await post("/drain-checks", body, headersOf("volunteerOtherGroup"));
    expect(resend.statusCode).toBe(200);
    expect(resend.json()).toMatchObject({ id: body.id });
  } finally {
    await ctx.t.db.insert(workingGroupMemberships).values({
      userId,
      workingGroupId: cast.otherGroup.workingGroupId,
      isCoordinator: false,
    });
  }
});

test("an empty check is stored like any other, with no animals", async () => {
  const body = checkBody();
  const res = await post("/drain-checks", body, headersOf("organizationAdmin"));
  expect(res.statusCode).toBe(201);
  expect(res.json()).toMatchObject({ id: body.id, outcome: "empty", animals: [], location: null });
  const [row] = await ctx.t.db.select().from(drainChecks).where(eq(drainChecks.id, body.id));
  expect(row).toMatchObject({ outcome: "empty", userId: cast.members.organizationAdmin.userId });
  expect(
    await ctx.t.db
      .select()
      .from(drainCheckAnimals)
      .where(eq(drainCheckAnimals.drainCheckId, body.id)),
  ).toEqual([]);
});

test("an unknown drain is 404", async () => {
  const res = await post("/drain-checks", checkBody({ drainId: uuidv7() }), headersOf("volunteer"));
  expect(res.statusCode).toBe(404);
  expect(res.json()).toMatchObject({ code: "not_found" });
});

test("a check for a round the server does not know is 409 round_unknown", async () => {
  const res = await post("/drain-checks", checkBody({ roundId: uuidv7() }), headersOf("volunteer"));
  expect(res.statusCode).toBe(409);
  expect(res.json()).toMatchObject({ code: "round_unknown" });
});

test("a check in someone else's round is 400 at roundId; a drain outside the round's organization at drainId", async () => {
  const othersRound = await startedRound("coordinator");
  const res = await post(
    "/drain-checks",
    checkBody({ roundId: othersRound }),
    headersOf("volunteer"),
  );
  expect(res.statusCode).toBe(400);
  expect(res.json()).toMatchObject({ code: "invalid_request", issues: [{ path: "roundId" }] });

  // Only someone in both organizations reaches this.
  const userId = cast.members.volunteer.userId;
  await ctx.t.db.insert(workingGroupMemberships).values({
    userId,
    workingGroupId: cast.foreignGroup.workingGroupId,
    isCoordinator: false,
  });
  try {
    const ownRound = await startedRound("volunteer");
    const outside = await post(
      "/drain-checks",
      checkBody({ roundId: ownRound, drainId: f1 }),
      headersOf("volunteer"),
    );
    expect(outside.statusCode).toBe(400);
    expect(outside.json()).toMatchObject({
      code: "invalid_request",
      issues: [{ path: "drainId" }],
    });
  } finally {
    await ctx.t.db
      .delete(workingGroupMemberships)
      .where(
        and(
          eq(workingGroupMemberships.userId, userId),
          eq(workingGroupMemberships.workingGroupId, cast.foreignGroup.workingGroupId),
        ),
      );
  }
});

test("a check after the system closed its round joins it and does not reopen it", async () => {
  const startedAt = new Date(Date.now() - 3 * 60 * 60_000);
  const roundId = await startedRound("coordinator", startedAt.toISOString());
  await ctx.t.db
    .update(rounds)
    .set({ endedAt: startedAt, endedBy: "system" })
    .where(eq(rounds.id, roundId));
  const id = await recorded("coordinator", { roundId });
  const [check] = await ctx.t.db.select().from(drainChecks).where(eq(drainChecks.id, id));
  expect(check!.roundId).toBe(roundId);
  expect(await roundOf(roundId)).toMatchObject({
    endedAt: startedAt,
    endedBy: "system",
    lastActivityAt: startedAt,
  });
});

test("a check in a running round moves its last activity forward, never back", async () => {
  const startedAt = Date.now() - 30 * 60_000;
  const roundId = await startedRound("organizationAdmin", new Date(startedAt).toISOString());
  const later = new Date(startedAt + 20 * 60_000);
  await recorded("organizationAdmin", { roundId, observedAt: later.toISOString() });
  expect((await roundOf(roundId)).lastActivityAt).toEqual(later);
  await recorded("organizationAdmin", {
    roundId,
    observedAt: new Date(startedAt + 10 * 60_000).toISOString(),
  });
  expect(await roundOf(roundId)).toMatchObject({ lastActivityAt: later, endedAt: null });
});

test("PATCH changes only the fields it sends; twice changes nothing the second time", async () => {
  const id = await recorded("volunteer", {
    outcome: "animals",
    animals: [{ kind: "species", speciesId: pad, condition: "alive", count: 1 }],
  });
  const first = await inject("PATCH", `/drain-checks/${id}`, headersOf("volunteer"), {
    note: "Pad zat onder blad",
  });
  expect(first.statusCode).toBe(200);
  const changed = first.json();
  expect(changed).toMatchObject({
    id,
    note: "Pad zat onder blad",
    outcome: "animals",
    animals: [{ kind: "species", speciesId: pad, condition: "alive", count: 1 }],
    changed: true,
  });
  expect(changed.updatedAt > changed.receivedAt).toBe(true);

  const second = await inject("PATCH", `/drain-checks/${id}`, headersOf("volunteer"), {
    note: "Pad zat onder blad",
  });
  expect(second.statusCode).toBe(200);
  expect(second.json()).toEqual(changed);

  const get = await inject("GET", `/drain-checks/${id}`, headersOf("volunteer"));
  expect(get.statusCode).toBe(200);
  expect(get.json()).toEqual(changed);

  // An empty body or an unknown field is 400.
  for (const payload of [{}, { drainId: t1 }]) {
    const res = await inject("PATCH", `/drain-checks/${id}`, headersOf("volunteer"), payload);
    expect(res.statusCode).toBe(400);
  }
});

test("a PATCH whose merged check breaks a rule is 400 at that field", async () => {
  const id = await recorded("volunteer", {
    outcome: "animals",
    animals: [{ kind: "unknown", condition: "dead", count: 1 }],
  });
  const res = await inject("PATCH", `/drain-checks/${id}`, headersOf("volunteer"), {
    outcome: "empty",
  });
  expect(res.statusCode).toBe(400);
  expect(res.json()).toMatchObject({ code: "invalid_request", issues: [{ path: "animals" }] });
  const fixed = await inject("PATCH", `/drain-checks/${id}`, headersOf("volunteer"), {
    outcome: "empty",
    animals: [],
  });
  expect(fixed.statusCode).toBe(200);
  expect(fixed.json()).toMatchObject({ outcome: "empty", animals: [] });
});

test("PATCH after 24 hours is 409 check_locked; another person's check is 404", async () => {
  const id = await recorded("volunteer");
  await expectStatuses(
    cast,
    {
      platformAdmin: 404,
      platformAdminUnconfirmed: 404,
      organizationAdmin: 404,
      organizationAdminUnconfirmed: 404,
      coordinator: 404,
      volunteer: 200,
      volunteerOtherGroup: 404,
      coordinatorOtherOrganization: 404,
      organizationAdminOtherOrganization: 404,
      applicant: 404,
      anonymous: 401,
    },
    (h) => inject("PATCH", `/drain-checks/${id}`, h, { note: "Gezien" }),
  );
  await ctx.t.db
    .update(drainChecks)
    .set({ receivedAt: new Date(Date.now() - CHECK_CHANGE_WINDOW_MS - 1000) })
    .where(eq(drainChecks.id, id));
  const locked = await inject("PATCH", `/drain-checks/${id}`, headersOf("volunteer"), {
    note: "Te laat",
  });
  expect(locked.statusCode).toBe(409);
  expect(locked.json()).toMatchObject({ code: "check_locked" });
  const removed = await inject("DELETE", `/drain-checks/${id}`, headersOf("volunteer"));
  expect(removed.statusCode).toBe(409);
  expect(removed.json()).toMatchObject({ code: "check_locked" });
  // Still readable by its maker.
  expect((await inject("GET", `/drain-checks/${id}`, headersOf("volunteer"))).json()).toMatchObject(
    { note: "Gezien" },
  );
});

test("DELETE twice answers 204 twice; a removed check is 404 for GET and PATCH", async () => {
  const id = await recorded("coordinator");
  expect((await inject("DELETE", `/drain-checks/${id}`, headersOf("volunteer"))).statusCode).toBe(
    404,
  );
  const first = await inject("DELETE", `/drain-checks/${id}`, headersOf("coordinator"));
  expect(first.statusCode).toBe(204);
  expect(first.body).toBe("");
  expect((await inject("DELETE", `/drain-checks/${id}`, headersOf("coordinator"))).statusCode).toBe(
    204,
  );
  const [row] = await ctx.t.db.select().from(drainChecks).where(eq(drainChecks.id, id));
  expect(row!.deletedBy).toBe(cast.members.coordinator.userId);
  expect((await inject("GET", `/drain-checks/${id}`, headersOf("coordinator"))).statusCode).toBe(
    404,
  );
  expect(
    (await inject("PATCH", `/drain-checks/${id}`, headersOf("coordinator"), { note: "x" }))
      .statusCode,
  ).toBe(404);
  expect(
    (await inject("DELETE", `/drain-checks/${uuidv7()}`, headersOf("coordinator"))).statusCode,
  ).toBe(404);
});

test("only the maker may read a check", async () => {
  const id = await recorded("volunteer");
  await expectStatuses(
    cast,
    {
      platformAdmin: 404,
      platformAdminUnconfirmed: 404,
      organizationAdmin: 404,
      organizationAdminUnconfirmed: 404,
      coordinator: 404,
      volunteer: 200,
      volunteerOtherGroup: 404,
      coordinatorOtherOrganization: 404,
      organizationAdminOtherOrganization: 404,
      applicant: 404,
      anonymous: 401,
    },
    (h) => inject("GET", `/drain-checks/${id}`, h),
  );
});

test("observedAt 6 minutes ahead is 400 at observedAt", async () => {
  const ahead = new Date(Date.now() + 6 * 60_000).toISOString();
  const res = await post("/drain-checks", checkBody({ observedAt: ahead }), headersOf("volunteer"));
  expect(res.statusCode).toBe(400);
  expect(res.json()).toMatchObject({ code: "invalid_request", issues: [{ path: "observedAt" }] });
});

test("an animal with a species that does not exist is 400 at animals.0.speciesId", async () => {
  const body = checkBody({
    outcome: "animals",
    animals: [{ kind: "species", speciesId: uuidv7(), condition: "alive", count: 1 }],
  });
  const res = await post("/drain-checks", body, headersOf("volunteer"));
  expect(res.statusCode).toBe(400);
  expect(res.json()).toMatchObject({
    code: "invalid_request",
    issues: [{ path: "animals.0.speciesId" }],
  });
  expect(await ctx.t.db.select().from(drainChecks).where(eq(drainChecks.id, body.id))).toEqual([]);

  const id = await recorded("volunteer");
  const patch = await inject("PATCH", `/drain-checks/${id}`, headersOf("volunteer"), {
    outcome: "animals",
    animals: [{ kind: "species", speciesId: uuidv7(), condition: "alive", count: 1 }],
  });
  expect(patch.statusCode).toBe(400);
  expect(patch.json()).toMatchObject({ issues: [{ path: "animals.0.speciesId" }] });
});

const suggestionsOf = (organizationId: string, headers: Record<string, string>) =>
  inject("GET", `/organizations/${organizationId}/animal-suggestions`, headers);

test("who may read the animal suggestions", () =>
  expectStatuses(
    cast,
    {
      platformAdmin: 200,
      platformAdminUnconfirmed: 200,
      organizationAdmin: 200,
      organizationAdminUnconfirmed: 200,
      coordinator: 200,
      volunteer: 200,
      volunteerOtherGroup: 200,
      coordinatorOtherOrganization: 404,
      organizationAdminOtherOrganization: 404,
      applicant: 404,
      anonymous: 401,
    },
    (h) => suggestionsOf(cast.organization.id, h),
  ));

test("the animal suggestions count this organization's checks only", async () => {
  await recorded("volunteer", {
    outcome: "animals",
    animals: [{ kind: "other", otherName: "eigen muis", condition: "dead", count: 1 }],
  });
  await recorded("coordinatorOtherOrganization", {
    drainId: f1,
    outcome: "animals",
    animals: [{ kind: "other", otherName: "vreemde muis", condition: "dead", count: 1 }],
  });
  const res = await suggestionsOf(cast.organization.id, headersOf("volunteer"));
  expect(res.statusCode).toBe(200);
  const { suggestions } = res.json() as { suggestions: { kind: string; otherName?: string }[] };
  expect(suggestions).toContainEqual({ kind: "other", otherName: "eigen muis", uses: 1 });
  expect(suggestions.map((s) => s.otherName)).not.toContain("vreemde muis");
  expect(suggestions.map((s) => s.kind)).not.toContain("unknown");
});

test("the animal suggestions of an unknown organization are 404, also for a platform admin", async () => {
  const res = await suggestionsOf(uuidv7(), headersOf("platformAdmin"));
  expect(res.statusCode).toBe(404);
});

test("who may read a drain's checks", () =>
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
    (h) => inject("GET", `/drains/${t1}/checks`, h),
  ));

test("the checks of an unknown drain are 404, also for a platform admin", async () => {
  const res = await inject("GET", `/drains/${uuidv7()}/checks`, headersOf("platformAdmin"));
  expect(res.statusCode).toBe(404);
});

test("this season's checks, newest first; removed ones left out; changed ones marked", async () => {
  const t2 = await drainIdOf("T-2");
  const minutesAgo = (n: number) => new Date(Date.now() - n * 60_000).toISOString();
  const oldest = await recorded("volunteer", { drainId: t2, observedAt: minutesAgo(3) });
  const removed = await recorded("volunteer", { drainId: t2, observedAt: minutesAgo(2) });
  const newest = await recorded("volunteer", {
    drainId: t2,
    observedAt: minutesAgo(1),
    outcome: "failed",
    failureReason: "grate_stuck",
  });
  expect(
    (await inject("DELETE", `/drain-checks/${removed}`, headersOf("volunteer"))).statusCode,
  ).toBe(204);
  const patched = await inject("PATCH", `/drain-checks/${oldest}`, headersOf("volunteer"), {
    note: "Deksel zat klem",
  });
  expect(patched.statusCode).toBe(200);

  // The checks' own season, not the clock's: a run just after 1 November must not flip it.
  const season = seasonOf(new Date(minutesAgo(1)));
  const res = await inject(
    "GET",
    `/drains/${t2}/checks?season=${season}`,
    headersOf("coordinator"),
  );
  expect(res.statusCode).toBe(200);
  const body = res.json();
  expect(body.season).toBe(season);
  expect(body.checks.map((check: { id: string }) => check.id)).toEqual([newest, oldest]);
  expect(body.checks[0]).toMatchObject({
    outcome: "failed",
    failureReason: "grate_stuck",
    changed: false,
    inRound: false,
    person: { kind: "named", name: "Cast volunteer" },
  });
  expect(body.checks[1]).toMatchObject({ changed: true, note: "Deksel zat klem" });
  expect(Object.keys(body.checks[0]).sort()).toEqual(
    [
      "animals",
      "changed",
      "failureReason",
      "failureText",
      "id",
      "inRound",
      "note",
      "observedAt",
      "outcome",
      "person",
    ].sort(),
  );
});

test("?season=2026 gives last season's", async () => {
  const t10 = await drainIdOf("T-10");
  const id = uuidv7();
  const observedAt = new Date("2026-03-01T19:00:00.000Z");
  // A check of last season, written past the API, which would refuse it without a clearance then.
  await recordDrainCheck(ctx.t.db, {
    id,
    drainId: t10,
    roundId: null,
    observedAt: observedAt.toISOString(),
    location: null,
    outcome: "empty",
    failureReason: null,
    failureText: null,
    note: null,
    animals: [],
    userId: cast.members.volunteer.userId,
    now: observedAt,
  });

  const last = await inject("GET", `/drains/${t10}/checks?season=2026`, headersOf("coordinator"));
  expect(last.statusCode).toBe(200);
  expect(last.json()).toMatchObject({ season: 2026, checks: [{ id }] });
  const current = await inject("GET", `/drains/${t10}/checks`, headersOf("coordinator"));
  expect(current.json().checks).toEqual([]);
  const invalid = await inject(
    "GET",
    `/drains/${t10}/checks?season=1999`,
    headersOf("coordinator"),
  );
  expect(invalid.statusCode).toBe(400);
});

test("animals carry their Dutch names, other names and onbekend", async () => {
  const t10 = await drainIdOf("T-10");
  const id = await recorded("volunteer", {
    drainId: t10,
    outcome: "animals",
    animals: [
      { kind: "species", speciesId: pad, condition: "alive", count: 2 },
      { kind: "unknown", condition: "dead", count: 1 },
      { kind: "other", otherName: "muis", condition: "dead", count: 1 },
    ],
  });
  const res = await inject("GET", `/drains/${t10}/checks`, headersOf("organizationAdmin"));
  const check = res.json().checks.find((c: { id: string }) => c.id === id);
  expect(check.animals).toEqual([
    { kind: "species", speciesId: pad, name: "gewone pad", condition: "alive", count: 2 },
    { kind: "unknown", speciesId: null, name: "onbekend", condition: "dead", count: 1 },
    { kind: "other", speciesId: null, name: "muis", condition: "dead", count: 1 },
  ]);
});

test("the raw JSON names only people the viewer may see", async () => {
  const id = await recorded("volunteerOtherGroup");
  const personIn = async (member: CastMember) => {
    const res = await inject("GET", `/drains/${t1}/checks`, headersOf(member));
    expect(res.statusCode).toBe(200);
    expect(res.body).not.toContain("@");
    expect(res.body).not.toContain(cast.members.volunteerOtherGroup.userId);
    return res.json().checks.find((check: { id: string }) => check.id === id).person;
  };
  expect(await personIn("coordinator")).toEqual({
    kind: "memberOf",
    workingGroupName: "Cast Andere werkgroep",
  });
  expect(await personIn("organizationAdmin")).toEqual({
    kind: "named",
    name: "Cast volunteerOtherGroup",
  });
});

test("pages of 50 by a cursor: the second page continues exactly; a bad cursor is 400", async () => {
  const t2 = await drainIdOf("T-2");
  // 51 checks of an old season, written past the API; the 50th and 51st share their moment.
  const moments = Array.from({ length: 51 }, (_, i) =>
    new Date(Date.UTC(2025, 2, 1, 19, 0) - i * 60_000).toISOString(),
  );
  moments[50] = moments[49]!;
  const ids: string[] = [];
  for (const observedAt of moments) {
    const id = uuidv7();
    ids.push(id);
    await recordDrainCheck(ctx.t.db, {
      id,
      drainId: t2,
      roundId: null,
      observedAt,
      location: null,
      outcome: "empty",
      failureReason: null,
      failureText: null,
      note: null,
      animals: [],
      userId: cast.members.volunteer.userId,
      now: new Date(observedAt),
    });
  }

  const first = await inject("GET", `/drains/${t2}/checks?season=2025`, headersOf("coordinator"));
  expect(first.statusCode).toBe(200);
  const firstBody = first.json();
  expect(firstBody.checks).toHaveLength(50);
  expect(firstBody.nextCursor).toBe(`2025-03-01T18:11:00.000000Z_${firstBody.checks[49].id}`);
  const second = await inject(
    "GET",
    `/drains/${t2}/checks?season=2025&cursor=${encodeURIComponent(firstBody.nextCursor)}`,
    headersOf("coordinator"),
  );
  expect(second.statusCode).toBe(200);
  const secondBody = second.json();
  expect(secondBody).toMatchObject({ season: 2025, nextCursor: null });
  // Equal moments go by ID, newest first: the later UUIDv7 of the pair comes first.
  const expected = ids.slice(0, 49).concat([ids[50]!, ids[49]!]);
  expect(
    [...firstBody.checks, ...secondBody.checks].map((check: { id: string }) => check.id),
  ).toEqual(expected);

  for (const cursor of [
    "x",
    "2025-03-01T18:11:00.000Z_" + ids[0],
    "2025-03-01T18:11:00.000000Z_1",
  ]) {
    const res = await inject(
      "GET",
      `/drains/${t2}/checks?cursor=${encodeURIComponent(cursor)}`,
      headersOf("coordinator"),
    );
    expect(res.statusCode).toBe(400);
    expect(res.json().code).toBe("invalid_request");
  }
});
