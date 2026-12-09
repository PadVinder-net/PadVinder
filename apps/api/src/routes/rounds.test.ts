import { SAFETY_TEST } from "@padvinder/contracts";
import {
  recordSafetyClearance,
  rounds,
  safetyClearances,
  transects,
  workingGroupMemberships,
} from "@padvinder/db";
import { eq, inArray } from "drizzle-orm";
import { v7 as uuidv7 } from "uuid";
import { afterAll, beforeAll, expect, test } from "vitest";
import { createCast, expectStatuses, type Cast, type CastMember } from "../testing/cast";
import { createTestApp, type TestApp } from "../testing/login";
import { createCastTransects } from "../testing/transects";

let ctx: TestApp;
let cast: Cast;
/** Rondje Noord, the drain route of `cast.workingGroup`. */
let noord: string;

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

beforeAll(async () => {
  ctx = await createTestApp();
  cast = await createCast(ctx);
  ({ transectId: noord } = await createCastTransects(ctx, cast));
  await clearCast();
});
afterAll(() => ctx.close());

const post = (url: string, payload: object, headers: Record<string, string>) =>
  ctx.app.inject({ method: "POST", url: `/api${url}`, headers, payload });
const get = (url: string, headers: Record<string, string>) =>
  ctx.app.inject({ url: `/api${url}`, headers });
const headersOf = (member: CastMember) => cast.members[member].headers;
const now = () => new Date().toISOString();
const startBody = (overrides: Record<string, unknown> = {}) => ({
  id: uuidv7(),
  transectId: noord,
  startedAt: now(),
  ...overrides,
});

test("who may start a round on Rondje Noord", () =>
  expectStatuses(
    cast,
    {
      platformAdmin: 404,
      platformAdminUnconfirmed: 404,
      organizationAdmin: 201,
      organizationAdminUnconfirmed: 201,
      coordinator: 201,
      volunteer: 201,
      volunteerOtherGroup: 403,
      coordinatorOtherOrganization: 404,
      organizationAdminOtherOrganization: 404,
      applicant: 404,
      anonymous: 401,
    },
    (h) => post("/rounds", startBody(), h),
  ));

test("without this season's clearance the same members get safety_test_required", async () => {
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
        volunteerOtherGroup: 403,
        coordinatorOtherOrganization: 404,
        organizationAdminOtherOrganization: 404,
        applicant: 404,
        anonymous: 401,
      },
      (h) => post("/rounds", startBody(), h),
    );
  } finally {
    await clearCast();
  }
});

test("a new round answers 201 with the round, and the same ID twice is one round", async () => {
  const startedAt = new Date(Date.now() - 60 * 60_000);
  const body = startBody({ startedAt: startedAt.toISOString() });
  const first = await post("/rounds", body, headersOf("volunteer"));
  expect(first.statusCode).toBe(201);
  expect(first.json()).toEqual({
    id: body.id,
    organizationId: cast.organization.id,
    transectId: noord,
    startedAt: startedAt.toISOString(),
    endedAt: null,
    endedBy: null,
    lastActivityAt: startedAt.toISOString(),
  });
  const second = await post("/rounds", body, headersOf("volunteer"));
  expect(second.statusCode).toBe(200);
  expect(second.json()).toEqual(first.json());
  expect(await ctx.t.db.select().from(rounds).where(eq(rounds.id, body.id))).toHaveLength(1);

  const taken = await post("/rounds", body, headersOf("coordinator"));
  expect(taken.statusCode).toBe(409);
  expect(taken.json()).toMatchObject({ code: "id_in_use" });
});

test("a resend answers the stored round even without a clearance now", async () => {
  const body = startBody();
  expect((await post("/rounds", body, headersOf("coordinator"))).statusCode).toBe(201);
  await removeClearances([cast.members.coordinator.userId]);
  try {
    const resend = await post("/rounds", body, headersOf("coordinator"));
    expect(resend.statusCode).toBe(200);
    expect(resend.json()).toMatchObject({ id: body.id, transectId: noord });
  } finally {
    await clearCast();
  }
});

test("a resend answers the stored round after the person lost their membership", async () => {
  const body = startBody();
  expect((await post("/rounds", body, headersOf("volunteer"))).statusCode).toBe(201);
  const userId = cast.members.volunteer.userId;
  await ctx.t.db.delete(workingGroupMemberships).where(eq(workingGroupMemberships.userId, userId));
  try {
    const resend = await post("/rounds", body, headersOf("volunteer"));
    expect(resend.statusCode).toBe(200);
    expect(resend.json()).toMatchObject({ id: body.id, transectId: noord });
  } finally {
    await ctx.t.db.insert(workingGroupMemberships).values({
      userId,
      workingGroupId: cast.workingGroup.workingGroupId,
      isCoordinator: false,
    });
  }
});

test("an unknown transect is 404", async () => {
  const res = await post("/rounds", startBody({ transectId: uuidv7() }), headersOf("volunteer"));
  expect(res.statusCode).toBe(404);
  expect(res.json()).toMatchObject({ code: "not_found" });
});

test("a regular transect is 409 transect_not_walkable", async () => {
  const [route] = await ctx.t.db.select().from(transects).where(eq(transects.id, noord));
  const [regular] = await ctx.t.db
    .insert(transects)
    .values({
      organizationId: cast.organization.id,
      workingGroupId: cast.workingGroup.workingGroupId,
      kind: "regular",
      name: "Paddenscherm",
      line: route!.line,
      waypoints: route!.waypoints,
      lengthM: route!.lengthM,
      color: route!.color,
    })
    .returning({ id: transects.id });
  const res = await post("/rounds", startBody({ transectId: regular!.id }), headersOf("volunteer"));
  expect(res.statusCode).toBe(409);
  expect(res.json()).toMatchObject({ code: "transect_not_walkable" });
});

test("only the owner may stop or read a round; others 404", async () => {
  const body = startBody();
  expect((await post("/rounds", body, headersOf("volunteer"))).statusCode).toBe(201);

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
    (h) => get(`/rounds/${body.id}`, h),
  );
  const detail = await get(`/rounds/${body.id}`, headersOf("volunteer"));
  expect(detail.json()).toMatchObject({
    round: { id: body.id, endedAt: null },
    transect: { id: noord, name: "Rondje Noord", kind: "drain" },
    checks: [],
    extraDrains: [],
  });
  expect(detail.json().drains).toHaveLength(3);
  // Never the owner's ID in the answer.
  expect(detail.body).not.toContain(cast.members.volunteer.userId);

  const endedAt = new Date().toISOString();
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
    (h) => post(`/rounds/${body.id}/stop`, { endedAt }, h),
  );
  const again = await post(
    `/rounds/${body.id}/stop`,
    { endedAt: new Date(Date.now() + 60_000).toISOString() },
    headersOf("volunteer"),
  );
  expect(again.statusCode).toBe(200);
  expect(again.json()).toMatchObject({
    id: body.id,
    endedAt: new Date(endedAt).toISOString(),
    endedBy: "person",
  });
  expect((await get(`/rounds/${uuidv7()}`, headersOf("volunteer"))).statusCode).toBe(404);
});

test("startedAt 6 minutes ahead is 400 at startedAt", async () => {
  const ahead = new Date(Date.now() + 6 * 60_000).toISOString();
  const res = await post("/rounds", startBody({ startedAt: ahead }), headersOf("volunteer"));
  expect(res.statusCode).toBe(400);
  expect(res.json()).toMatchObject({ code: "invalid_request", issues: [{ path: "startedAt" }] });
});

test("an endedAt before the start or 6 minutes ahead is 400 at endedAt", async () => {
  const body = startBody({ startedAt: new Date(Date.now() - 60_000).toISOString() });
  expect((await post("/rounds", body, headersOf("coordinator"))).statusCode).toBe(201);
  for (const endedAt of [
    new Date(Date.now() - 120_000).toISOString(),
    new Date(Date.now() + 6 * 60_000).toISOString(),
  ]) {
    const res = await post(`/rounds/${body.id}/stop`, { endedAt }, headersOf("coordinator"));
    expect(res.statusCode).toBe(400);
    expect(res.json()).toMatchObject({ code: "invalid_request", issues: [{ path: "endedAt" }] });
  }
  const [row] = await ctx.t.db.select().from(rounds).where(eq(rounds.id, body.id));
  expect(row!.endedAt).toBeNull();
});

test("running-round answers the own running round with its route's name, or null", async () => {
  const body = startBody();
  expect((await post("/rounds", body, headersOf("organizationAdmin"))).statusCode).toBe(201);
  const running = await get("/me/running-round", headersOf("organizationAdmin"));
  expect(running.statusCode).toBe(200);
  expect(running.json()).toEqual({
    round: {
      id: body.id,
      organizationId: cast.organization.id,
      transectId: noord,
      transectName: "Rondje Noord",
      startedAt: new Date(body.startedAt).toISOString(),
      endedAt: null,
      endedBy: null,
      lastActivityAt: new Date(body.startedAt).toISOString(),
    },
  });
  // An applicant never started one.
  expect((await get("/me/running-round", headersOf("applicant"))).json()).toEqual({ round: null });
  await post(`/rounds/${body.id}/stop`, { endedAt: now() }, headersOf("organizationAdmin"));
  expect((await get("/me/running-round", headersOf("organizationAdmin"))).json()).toEqual({
    round: null,
  });
  expect((await get("/me/running-round", {})).statusCode).toBe(401);
});
