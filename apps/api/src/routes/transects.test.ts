import { randomUUID } from "node:crypto";
import { SAFETY_TEST, type TransectRoute } from "@padvinder/contracts";
import {
  auditLogEntries,
  drains,
  getTransect,
  recordSafetyClearance,
  sessions,
  type CheckViewer,
} from "@padvinder/db";
import { and, eq, inArray, isNotNull } from "drizzle-orm";
import { v7 as uuidv7 } from "uuid";
import { afterAll, beforeAll, expect, test } from "vitest";
import {
  createCast,
  expectStatuses,
  type Cast,
  type CastMember,
  type ExpectedStatuses,
} from "../testing/cast";
import { createTestApp, type TestApp } from "../testing/login";
import { createCastTransects, northOf, routeThrough } from "../testing/transects";

let ctx: TestApp;
let cast: Cast;
let transectId: string;
let otherGroupTransectId: string;
let foreignTransectId: string;
/** The cast drains of `cast.organization`, west to east. */
let own: { id: string; longitude: number; latitude: number }[];
let foreignDrainId: string;
/** A route through the cast drains, the same as the cast transect's. */
let route: TransectRoute;

beforeAll(async () => {
  ctx = await createTestApp();
  cast = await createCast(ctx);
  ({ transectId, otherGroupTransectId, foreignTransectId } = await createCastTransects(ctx, cast));
  const rows = await ctx.t.db
    .select({ id: drains.id, municipalId: drains.municipalId, location: drains.location })
    .from(drains)
    .where(inArray(drains.municipalId, ["T-1", "T-2", "T-10", "F-1"]));
  own = rows
    .filter((r) => r.municipalId !== "F-1")
    .map((r) => ({ id: r.id, longitude: r.location.x, latitude: r.location.y }))
    .sort((a, b) => a.longitude - b.longitude);
  foreignDrainId = rows.find((r) => r.municipalId === "F-1")!.id;
  route = routeThrough(
    own,
    own.map((d) => d.id),
  );
});
afterAll(() => ctx.close());

const get = (url: string, headers: Record<string, string>) =>
  ctx.app.inject({ url: `/api${url}`, headers });
const post = (url: string, headers: Record<string, string>, payload: unknown) =>
  ctx.app.inject({ method: "POST", url: `/api${url}`, headers, payload: payload as object });
const patch = (id: string, headers: Record<string, string>, payload: unknown) =>
  ctx.app.inject({
    method: "PATCH",
    url: `/api/transects/${id}`,
    headers,
    payload: payload as object,
  });
const headersOf = (member: CastMember) => cast.members[member].headers;
/** For reads that only look at the transect itself, not at who walks it. */
const unseen = {
  viewer: {
    userId: randomUUID(),
    memberships: [],
    adminOfOrganizationIds: [],
    isPlatformAdmin: false,
  } satisfies CheckViewer,
  now: new Date(),
};
const currentUpdatedAt = async (id: string) => (await getTransect(ctx.t.db, id, unseen))!.updatedAt;
const groupOf = async (id: string) => (await getTransect(ctx.t.db, id, unseen))!.workingGroupId;
const newTransect = (overrides: Record<string, unknown> = {}) => ({
  workingGroupId: cast.workingGroup.workingGroupId,
  name: `Traject ${randomUUID()}`,
  kind: "drain",
  route,
  ...overrides,
});

const viewers: ExpectedStatuses = {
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
};

test("who lists an organization's transects", () =>
  expectStatuses(cast, viewers, (h) => get(`/organizations/${cast.organization.id}/transects`, h)));

test("who reads the transect lines", () =>
  expectStatuses(cast, viewers, (h) =>
    get(`/organizations/${cast.organization.id}/transects/map`, h),
  ));

test("who reads one transect", () =>
  expectStatuses(cast, viewers, (h) => get(`/transects/${transectId}`, h)));

const makers: ExpectedStatuses = {
  platformAdmin: 201,
  platformAdminUnconfirmed: "passkey_required",
  organizationAdmin: 201,
  organizationAdminUnconfirmed: "passkey_required",
  coordinator: 201,
  volunteer: 403,
  volunteerOtherGroup: 403,
  coordinatorOtherOrganization: 404,
  organizationAdminOtherOrganization: 404,
  applicant: 404,
  anonymous: 401,
};

test("who makes a transect for the coordinator's group", () =>
  expectStatuses(cast, makers, (headers) =>
    post(`/organizations/${cast.organization.id}/transects`, headers, newTransect()),
  ));

const changers: ExpectedStatuses = {
  ...makers,
  platformAdmin: 200,
  organizationAdmin: 200,
  coordinator: 200,
};

test("who changes it", () =>
  expectStatuses(cast, changers, async (headers) =>
    patch(transectId, headers, {
      updatedAt: await currentUpdatedAt(transectId),
      name: `Rondje ${randomUUID()}`,
    }),
  ));

test("lists a page of transects and their lines, and refuses a bad cursor", async () => {
  const headers = headersOf("volunteer");
  const list = await get(`/organizations/${cast.organization.id}/transects`, headers);
  expect(list.statusCode).toBe(200);
  const body = list.json();
  expect(body.transects.map((t: { id: string }) => t.id)).toEqual(
    expect.arrayContaining([transectId, otherGroupTransectId]),
  );
  expect(body.transects.map((t: { id: string }) => t.id)).not.toContain(foreignTransectId);
  expect(body.matchingCount).toBe(body.transects.length);

  const map = await get(`/organizations/${cast.organization.id}/transects/map`, headers);
  expect(map.json().transects[0].line.type).toBe("LineString");

  const bad = await get(
    `/organizations/${cast.organization.id}/transects?cursor=nonsense`,
    headers,
  );
  expect(bad.statusCode).toBe(400);
  expect(bad.json().code).toBe("invalid_request");
  expect(bad.json().issues[0].path).toBe("cursor");
});

test("an unknown organization is 404, also for a platform admin", async () => {
  const admin = headersOf("platformAdmin");
  expect((await get(`/organizations/${uuidv7()}/transects`, admin)).statusCode).toBe(404);
  expect((await get(`/organizations/${uuidv7()}/transects/map`, admin)).statusCode).toBe(404);
  expect(
    (await post(`/organizations/${uuidv7()}/transects`, admin, newTransect())).statusCode,
  ).toBe(404);
  expect((await get(`/transects/${uuidv7()}`, admin)).statusCode).toBe(404);
});

test("a transect of another organization is 404, the same as an absent one", async () => {
  const mine = headersOf("organizationAdmin");
  const foreign = await get(`/transects/${foreignTransectId}`, mine);
  const absent = await get(`/transects/${uuidv7()}`, mine);
  expect(foreign.statusCode).toBe(404);
  expect(foreign.body).toBe(absent.body);
  const changed = await patch(foreignTransectId, mine, {
    updatedAt: await currentUpdatedAt(foreignTransectId),
    name: "Overgenomen",
  });
  expect(changed.statusCode).toBe(404);
});

test("a coordinator of another group of the organization gets 403 for a transect of that group", async () => {
  const response = await patch(otherGroupTransectId, headersOf("coordinator"), {
    updatedAt: await currentUpdatedAt(otherGroupTransectId),
    name: `Stationsroute ${randomUUID()}`,
  });
  expect(response.statusCode).toBe(403);
  expect(response.json().code).toBe("not_allowed");
});

test("a coordinator cannot move a transect to a group they do not coordinate", async () => {
  const away = await patch(transectId, headersOf("coordinator"), {
    updatedAt: await currentUpdatedAt(transectId),
    workingGroupId: cast.otherGroup.workingGroupId,
  });
  expect(away.statusCode).toBe(403);
  expect(await groupOf(transectId)).toBe(cast.workingGroup.workingGroupId);

  const toward = await patch(otherGroupTransectId, headersOf("coordinator"), {
    updatedAt: await currentUpdatedAt(otherGroupTransectId),
    workingGroupId: cast.workingGroup.workingGroupId,
  });
  expect(toward.statusCode).toBe(403);
  expect(await groupOf(otherGroupTransectId)).toBe(cast.otherGroup.workingGroupId);
});

test("an organization admin moves a transect to another group of the organization", async () => {
  const made = await post(
    `/organizations/${cast.organization.id}/transects`,
    headersOf("organizationAdmin"),
    newTransect(),
  );
  const { id, updatedAt } = made.json();
  const moved = await patch(id, headersOf("organizationAdmin"), {
    updatedAt,
    workingGroupId: cast.otherGroup.workingGroupId,
  });
  expect(moved.statusCode).toBe(200);
  expect(moved.json().workingGroup.id).toBe(cast.otherGroup.workingGroupId);
});

test("a coordinator never meets a passkey for transects", async () => {
  const stamped = await ctx.t.db
    .select({ id: sessions.id })
    .from(sessions)
    .where(
      and(
        eq(sessions.userId, cast.members.coordinator.userId),
        isNotNull(sessions.passkeyVerifiedAt),
      ),
    );
  expect(stamped).toHaveLength(0);
  const headers = headersOf("coordinator");
  const made = await post(
    `/organizations/${cast.organization.id}/transects`,
    headers,
    newTransect(),
  );
  expect(made.statusCode).toBe(201);
  const changed = await patch(made.json().id, headers, {
    updatedAt: made.json().updatedAt,
    active: false,
  });
  expect(changed.statusCode).toBe(200);
  expect((await get(`/transects/${transectId}`, headers)).statusCode).toBe(200);
  expect(
    (await get(`/street-network?organizationId=${cast.organization.id}`, headers)).statusCode,
  ).toBe(200);
});

test("a working group of another organization in the body is 400 at workingGroupId", async () => {
  const admin = headersOf("platformAdmin");
  for (const workingGroupId of [cast.foreignGroup.workingGroupId, uuidv7()]) {
    const made = await post(
      `/organizations/${cast.organization.id}/transects`,
      admin,
      newTransect({ workingGroupId }),
    );
    expect(made.statusCode).toBe(400);
    expect(made.json().code).toBe("invalid_request");
    expect(made.json().issues).toEqual([{ path: "workingGroupId", message: expect.any(String) }]);

    const moved = await patch(transectId, admin, {
      updatedAt: await currentUpdatedAt(transectId),
      workingGroupId,
    });
    expect(moved.statusCode).toBe(400);
    expect(moved.json().issues[0].path).toBe("workingGroupId");
  }
  expect(await groupOf(transectId)).toBe(cast.workingGroup.workingGroupId);
});

test("a drain of another organization in the route is 400 at its index", async () => {
  const admin = headersOf("organizationAdmin");
  const answers = [];
  for (const stranger of [foreignDrainId, uuidv7()]) {
    const response = await post(
      `/organizations/${cast.organization.id}/transects`,
      admin,
      newTransect({ route: { ...route, drainIds: [own[0]!.id, stranger] } }),
    );
    expect(response.statusCode).toBe(400);
    expect(response.json().code).toBe("invalid_request");
    expect(response.json().issues).toEqual([
      { path: "route.drainIds.1", message: expect.any(String) },
    ]);
    answers.push(response.body);
  }
  expect(answers[0]).toBe(answers[1]);
});

test("a drain too far from the line is 400 drain_not_along_line at its index", async () => {
  const response = await post(
    `/organizations/${cast.organization.id}/transects`,
    headersOf("coordinator"),
    newTransect({ route: routeThrough(northOf(own, 100), [own[1]!.id]) }),
  );
  expect(response.statusCode).toBe(400);
  expect(response.json().code).toBe("drain_not_along_line");
  expect(response.json().issues).toEqual([
    { path: "route.drainIds.0", message: expect.any(String), code: "drain_not_along_line" },
  ]);
});

test("a taken name is 409 name_taken at name", async () => {
  // Names are unique per working group, regardless of capitals.
  const { name } = (await getTransect(ctx.t.db, otherGroupTransectId, unseen))!;
  const response = await post(
    `/organizations/${cast.organization.id}/transects`,
    headersOf("organizationAdmin"),
    newTransect({ workingGroupId: cast.otherGroup.workingGroupId, name: name.toUpperCase() }),
  );
  expect(response.statusCode).toBe(409);
  expect(response.json().code).toBe("name_taken");
  expect(response.json().issues[0].path).toBe("name");
});

test("a stale updatedAt is 409 transect_changed", async () => {
  const headers = headersOf("coordinator");
  const stale = await currentUpdatedAt(transectId);
  const first = await patch(transectId, headers, {
    updatedAt: stale,
    name: `Eerst ${randomUUID()}`,
  });
  expect(first.statusCode).toBe(200);
  const name = first.json().name;
  const second = await patch(transectId, headers, {
    updatedAt: stale,
    name: `Later ${randomUUID()}`,
  });
  expect(second.statusCode).toBe(409);
  expect(second.json().code).toBe("transect_changed");
  expect((await getTransect(ctx.t.db, transectId, unseen))!.name).toBe(name);
});

test("a save with the route as read, sent twice, renames once and writes one audit entry", async () => {
  // Pins the round trip of the stored line: read as JSON, sent back unchanged, it is no change.
  const headers = headersOf("coordinator");
  const created = await post(
    `/organizations/${cast.organization.id}/transects`,
    headers,
    newTransect(),
  );
  expect(created.statusCode).toBe(201);
  const id = created.json().id;
  const read = (await get(`/transects/${id}`, headers)).json();
  const name = `Hernoemd ${randomUUID()}`;
  const body = {
    updatedAt: read.updatedAt,
    name,
    route: {
      line: read.line,
      waypoints: read.waypoints,
      drainIds: read.drains.map((d: { id: string }) => d.id),
    },
  };
  const first = await patch(id, headers, body);
  const second = await patch(id, headers, body);
  expect([first.statusCode, second.statusCode]).toEqual([200, 200]);
  expect(second.json().name).toBe(name);
  const entries = await ctx.t.db
    .select({ details: auditLogEntries.details })
    .from(auditLogEntries)
    .where(and(eq(auditLogEntries.subjectId, id), eq(auditLogEntries.action, "transect.updated")));
  expect(entries).toHaveLength(1);
  expect(entries[0]!.details).not.toHaveProperty("routeChanged");
});

test("a malformed updatedAt is 400", async () => {
  const response = await patch(transectId, headersOf("coordinator"), {
    updatedAt: "gisteren'); drop table transects; --",
    name: "Nieuw",
  });
  expect(response.statusCode).toBe(400);
  expect(response.json().code).toBe("invalid_request");
  expect(response.json().issues[0].path).toBe("updatedAt");
});

test("a line of one point is 400 at route.line", async () => {
  const p: [number, number] = [own[0]!.longitude, own[0]!.latitude];
  const response = await post(
    `/organizations/${cast.organization.id}/transects`,
    headersOf("coordinator"),
    newTransect({
      route: {
        waypoints: { type: "MultiPoint", coordinates: [p, p] },
        line: { type: "LineString", coordinates: [p, p] },
        drainIds: [],
      },
    }),
  );
  expect(response.statusCode).toBe(400);
  expect(response.json().code).toBe("invalid_request");
  expect(response.json().issues[0].path).toBe("route.line");
});

test("the detail says mayEdit for its coordinator and not for the other group's volunteer", async () => {
  const mine = await get(`/transects/${transectId}`, headersOf("coordinator"));
  expect(mine.json().mayEdit).toBe(true);
  const theirs = await get(`/transects/${transectId}`, headersOf("volunteerOtherGroup"));
  expect(theirs.json().mayEdit).toBe(false);
  // An unconfirmed admin could edit after a confirmation: the editor shows, and asks then.
  const unconfirmed = await get(
    `/transects/${transectId}`,
    headersOf("organizationAdminUnconfirmed"),
  );
  expect(unconfirmed.json().mayEdit).toBe(true);
});

test("the detail lists its drains in walking order", async () => {
  const body = (await get(`/transects/${transectId}`, headersOf("volunteer"))).json();
  expect(body.drains.map((d: { id: string }) => d.id)).toEqual(own.map((d) => d.id));
  expect(body.drains.map((d: { position: number }) => d.position)).toEqual([1, 2, 3]);
});

test("the raw JSON of a transect holds no person's name or address", async () => {
  const names = new RegExp(`Cast (${Object.keys(cast.members).join("|")})\\b`);
  for (const url of [
    `/transects/${transectId}`,
    `/organizations/${cast.organization.id}/transects`,
    `/organizations/${cast.organization.id}/transects/map`,
  ]) {
    const response = await get(url, headersOf("platformAdmin"));
    expect(response.statusCode).toBe(200);
    expect(response.body).not.toContain("@");
    expect(response.body).not.toMatch(names);
  }
});

test("a body with an unknown field is 400", async () => {
  const response = await post(
    `/organizations/${cast.organization.id}/transects`,
    headersOf("coordinator"),
    { ...newTransect(), colour: "#ff0000" },
  );
  expect(response.statusCode).toBe(400);
  expect(response.json().code).toBe("invalid_request");
});

test("each transect has its status and running rounds; the raw JSON names only people the viewer may see", async () => {
  const walker = cast.members.volunteer;
  const name = "Cast volunteer";
  await recordSafetyClearance(ctx.t.db, {
    id: uuidv7(),
    userId: walker.userId,
    testVersion: SAFETY_TEST.version,
    passedAt: new Date(),
    now: new Date(),
  });
  const before = await get(
    `/organizations/${cast.organization.id}/transects`,
    headersOf("volunteer"),
  );
  expect(before.json().transects.find((x: { id: string }) => x.id === transectId)).toMatchObject({
    checkStatus: { status: "due", decidingAttemptAt: null },
    runningRounds: [],
  });

  const roundId = uuidv7();
  const started = await post("/rounds", walker.headers, {
    id: roundId,
    transectId,
    startedAt: new Date().toISOString(),
  });
  expect(started.statusCode).toBe(201);
  try {
    const urls = [
      `/organizations/${cast.organization.id}/transects`,
      `/organizations/${cast.organization.id}/transects/map`,
    ];
    const roundOn = (text: string) => {
      const body = JSON.parse(text) as { transects: { id: string }[] };
      return body.transects.find((x) => x.id === transectId);
    };
    for (const url of urls) {
      // A volunteer of another group learns the walker's group, not their name.
      const outsider = (await get(url, headersOf("volunteerOtherGroup"))).body;
      expect(roundOn(outsider)).toMatchObject({
        checkStatus: { status: "beingWalked", decidingAttemptAt: null },
        runningRounds: [
          {
            id: roundId,
            startedAt: expect.any(String),
            isOwn: false,
            person: { kind: "memberOf", workingGroupName: "Cast Werkgroep" },
          },
        ],
      });
      expect(outsider).not.toContain(name);
      expect(outsider).not.toContain(walker.userId);
      expect(outsider).not.toContain("@");

      // The organization's admin sees the name.
      const admin = (await get(url, headersOf("organizationAdmin"))).body;
      expect(roundOn(admin)).toMatchObject({
        runningRounds: [{ id: roundId, isOwn: false, person: { kind: "named", name } }],
      });
      expect(admin).not.toContain(walker.userId);
      expect(admin).not.toContain("@");
    }

    const outsider = (await get(`/transects/${transectId}`, headersOf("volunteerOtherGroup"))).body;
    expect(JSON.parse(outsider)).toMatchObject({
      checkStatus: { status: "beingWalked", decidingAttemptAt: null },
      runningRounds: [
        { id: roundId, person: { kind: "memberOf", workingGroupName: "Cast Werkgroep" } },
      ],
    });
    expect(outsider).not.toContain(name);
    expect(outsider).not.toContain(walker.userId);
    const own = (await get(`/transects/${transectId}`, walker.headers)).json();
    expect(own.runningRounds).toEqual([
      expect.objectContaining({ id: roundId, isOwn: true, person: { kind: "named", name } }),
    ]);
  } finally {
    const stopped = await post(`/rounds/${roundId}/stop`, walker.headers, {
      endedAt: new Date().toISOString(),
    });
    expect(stopped.statusCode).toBe(200);
  }
});
