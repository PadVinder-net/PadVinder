import { SAFETY_TEST, type AppMap } from "@padvinder/contracts";
import {
  createTransect,
  recordSafetyClearance,
  createWorkingGroup,
  drains,
  updateWorkingGroup,
  workingGroupMemberships,
} from "@padvinder/db";
import { inArray } from "drizzle-orm";
import { v7 as uuidv7 } from "uuid";
import { afterAll, beforeAll, expect, test } from "vitest";
import { createCast, expectStatuses, type Cast, type CastMember } from "../testing/cast";
import { createTestApp, loginAs, type TestApp } from "../testing/login";
import { createCastTransects, routeThrough } from "../testing/transects";

let ctx: TestApp;
let cast: Cast;
let sideRouteId: string;
/** Stationsroute, the drain route of `cast.otherGroup`. */
let stationsroute: string;

beforeAll(async () => {
  ctx = await createTestApp();
  cast = await createCast(ctx);
  ({ otherGroupTransectId: stationsroute } = await createCastTransects(ctx, cast));
  const rows = await ctx.t.db
    .select({ id: drains.id, municipalId: drains.municipalId, location: drains.location })
    .from(drains)
    .where(inArray(drains.municipalId, ["T-1", "T-2"]));
  const points = rows
    .map((r) => ({ id: r.id, longitude: r.location.x, latitude: r.location.y }))
    .sort((a, b) => a.longitude - b.longitude);
  const system = { kind: "system" } as const;
  ({ transectId: sideRouteId } = await createTransect(
    ctx.t.db,
    {
      organizationId: cast.organization.id,
      workingGroupId: cast.otherGroup.workingGroupId,
      kind: "drain",
      name: "Zijroute",
      active: true,
      route: routeThrough(points, [points[0]!.id]),
    },
    system,
  ));
  await createTransect(
    ctx.t.db,
    {
      organizationId: cast.organization.id,
      workingGroupId: cast.workingGroup.workingGroupId,
      kind: "drain",
      name: "Oude route",
      active: false,
      route: routeThrough(points, [points[1]!.id]),
    },
    system,
  );
});
afterAll(() => ctx.close());

const get = (headers: Record<string, string>) => ctx.app.inject({ url: "/api/map", headers });
const mapOf = async (member: CastMember) =>
  (await get(cast.members[member].headers)).json() as AppMap;
const orgOf = (map: AppMap, name: string) => map.organizations.find((o) => o.name === name)!;

test("everyone logged in gets 200", () =>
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
      coordinatorOtherOrganization: 200,
      organizationAdminOtherOrganization: 200,
      applicant: 200,
      anonymous: 401,
    },
    (headers) => get(headers),
  ));

test("a volunteer gets every drain of the organization and only their group's route", async () => {
  const organization = orgOf(await mapOf("volunteer"), "Cast Organisatie");
  expect(organization.drains.map((d) => d.municipalId)).toEqual(["T-1", "T-2", "T-10"]);
  expect(organization.transects.map((t) => t.name)).toEqual(["Rondje Noord"]);
});

test("the volunteer of the other group gets the same drains and that group's routes", async () => {
  const organization = orgOf(await mapOf("volunteerOtherGroup"), "Cast Organisatie");
  expect(organization.drains.map((d) => d.municipalId)).toEqual(["T-1", "T-2", "T-10"]);
  expect(organization.transects.map((t) => t.name)).toEqual(["Stationsroute", "Zijroute"]);
});

test("a drain on another group's route names it, not shown, without its line", async () => {
  const text = (await get(cast.members.volunteer.headers)).body;
  const organization = (JSON.parse(text) as AppMap).organizations[0]!;
  const t1 = organization.drains.find((d) => d.municipalId === "T-1")!;
  expect(t1.transects).toContainEqual(
    expect.objectContaining({
      name: "Zijroute",
      workingGroupName: "Cast Andere werkgroep",
      shown: false,
    }),
  );
  expect(organization.transects.map((t) => t.id)).not.toContain(sideRouteId);
});

test("both admins of the organization get every active route, confirmed or not", async () => {
  const confirmed = await mapOf("organizationAdmin");
  const unconfirmed = await mapOf("organizationAdminUnconfirmed");
  expect(unconfirmed).toEqual(confirmed);
  const names = orgOf(confirmed, "Cast Organisatie").transects.map((t) => t.name);
  expect(names).toEqual(["Rondje Noord", "Stationsroute", "Zijroute"]);
});

test("a platform admin without a membership gets no organization", async () => {
  expect(await mapOf("platformAdmin")).toEqual({ organizations: [] });
  expect(await mapOf("platformAdminUnconfirmed")).toEqual({ organizations: [] });
});

test("someone of the other organization gets none of this organization's drains", async () => {
  const map = await mapOf("coordinatorOtherOrganization");
  expect(map.organizations.map((o) => o.name)).toEqual(["Cast Andere"]);
  const organization = map.organizations[0]!;
  expect(organization.drains.map((d) => d.municipalId)).toEqual(["F-1"]);
  expect(organization.transects.map((t) => t.name)).toEqual(["Dorpsroute"]);
});

test("the applicant gets an empty list", async () => {
  expect(await mapOf("applicant")).toEqual({ organizations: [] });
});

test("someone in two organizations gets both, by name", async () => {
  const email = "cast-two-organizations@example.test";
  const login = await loginAs(ctx, email, { name: "Cast twee" });
  await ctx.t.db.insert(workingGroupMemberships).values([
    {
      userId: login.userId,
      workingGroupId: cast.workingGroup.workingGroupId,
      isCoordinator: false,
    },
    {
      userId: login.userId,
      workingGroupId: cast.foreignGroup.workingGroupId,
      isCoordinator: false,
    },
  ]);
  const map = (await get(login.headers)).json() as AppMap;
  expect(map.organizations.map((o) => o.name)).toEqual(["Cast Andere", "Cast Organisatie"]);
});

test("the raw answer holds no person's name or address", async () => {
  const members = Object.keys(cast.members) as CastMember[];
  for (const member of members) {
    const text = (await get(cast.members[member].headers)).body;
    expect(text).not.toContain("@");
    for (const other of members) expect(text).not.toContain(`Cast ${other}`);
  }
});

test("a member of a switched-off group gets nothing", async () => {
  const system = { kind: "system" } as const;
  const group = await createWorkingGroup(
    ctx.t.db,
    {
      organizationId: cast.organization.id,
      name: "Cast Uitgezet",
      city: "Enschede",
      coordinatorEmail: "cast-uitgezet-coordinator@example.test",
    },
    system,
  );
  const login = await loginAs(ctx, "cast-uitgezet@example.test", { name: "Cast uitgezet" });
  await ctx.t.db
    .insert(workingGroupMemberships)
    .values({ userId: login.userId, workingGroupId: group.id, isCoordinator: false });
  expect(((await get(login.headers)).json() as AppMap).organizations).toHaveLength(1);
  await updateWorkingGroup(
    ctx.t.db,
    { workingGroupId: group.id, patch: { active: false } },
    system,
  );
  expect((await get(login.headers)).json()).toEqual({ organizations: [] });
});

test("the raw map answer names only fellow members", async () => {
  const walker = cast.members.volunteerOtherGroup;
  const name = "Cast volunteerOtherGroup";
  await recordSafetyClearance(ctx.t.db, {
    id: uuidv7(),
    userId: walker.userId,
    testVersion: SAFETY_TEST.version,
    passedAt: new Date(),
    now: new Date(),
  });
  const roundId = uuidv7();
  const started = await ctx.app.inject({
    method: "POST",
    url: "/api/rounds",
    headers: walker.headers,
    payload: { id: roundId, transectId: stationsroute, startedAt: new Date().toISOString() },
  });
  expect(started.statusCode).toBe(201);
  try {
    const roundsOn = (map: AppMap) =>
      orgOf(map, "Cast Organisatie").transects.find((x) => x.id === stationsroute)!;

    // The organization's admin sees the name, and so does the person.
    const admin = roundsOn(await mapOf("organizationAdmin"));
    expect(admin.checkStatus.status).toBe("beingWalked");
    expect(admin.runningRounds).toEqual([
      {
        id: roundId,
        startedAt: expect.any(String),
        isOwn: false,
        person: { kind: "named", name },
      },
    ]);
    expect(roundsOn(await mapOf("volunteerOtherGroup")).runningRounds).toEqual([
      expect.objectContaining({ isOwn: true, person: { kind: "named", name } }),
    ]);

    // An admin without a passkey confirmation sees it as the member of Cast Werkgroep they are.
    const text = (await get(cast.members.organizationAdminUnconfirmed.headers)).body;
    expect(roundsOn(JSON.parse(text) as AppMap).runningRounds).toEqual([
      expect.objectContaining({
        isOwn: false,
        person: { kind: "memberOf", workingGroupName: "Cast Andere werkgroep" },
      }),
    ]);
    expect(text).not.toContain(name);
    // A volunteer of the other group does not see the route at all, nor the name.
    const volunteer = (await get(cast.members.volunteer.headers)).body;
    expect(volunteer).not.toContain(stationsroute);
    expect(volunteer).not.toContain(name);
  } finally {
    const stopped = await ctx.app.inject({
      method: "POST",
      url: `/api/rounds/${roundId}/stop`,
      headers: walker.headers,
      payload: { endedAt: new Date().toISOString() },
    });
    expect(stopped.statusCode).toBe(200);
  }
});
