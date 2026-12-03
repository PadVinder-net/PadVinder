import { eq } from "drizzle-orm";
import type { AppMap, LineString } from "@padvinder/contracts";
import { afterAll, beforeAll, expect, test } from "vitest";
import { createOrganization, createWorkingGroup, updateWorkingGroup } from "./admin";
import { getAppMap, appMapOrganizationIds, type AppMapAccess } from "./app-map";
import { importTestDrains } from "./drains-testing";
import { drains as drainsTable } from "./schema";
import { createTestDatabase, type TestDatabase } from "./testing";
import { createTransect, getTransect, updateTransect } from "./transects";
import { buildTestLine } from "./transects-testing";

let t: TestDatabase | undefined;
let counter = 0;
const M = 1 / 111195;
const LAT = 52.0365;

const line: LineString = buildTestLine([
  { longitude: 5.172, latitude: LAT },
  { longitude: 5.176, latitude: LAT },
]);
const waypoints = {
  type: "MultiPoint" as const,
  coordinates: [
    [5.172, LAT],
    [5.176, LAT],
  ] as [number, number][],
};

type Org = {
  id: string;
  name: string;
  noord: string;
  zuid: string;
  drains: Record<string, string>;
  a: string;
  b: string;
  user: { kind: "user"; userId: string };
};

beforeAll(async () => {
  t = await createTestDatabase();
});
afterAll(async () => {
  await t?.drop();
});

const m = (workingGroupId: string, organizationId: string) => ({
  membershipId: `m-${workingGroupId}`,
  workingGroupId,
  organizationId,
  isCoordinator: false,
});

async function newOrg(): Promise<Org> {
  counter += 1;
  const name = `Kaart ${counter}`;
  const created = await createOrganization(
    t!.db,
    { name, adminEmail: `map-${counter}@example.test` },
    { kind: "system" },
  );
  const group = async (g: string) =>
    (
      await createWorkingGroup(
        t!.db,
        {
          organizationId: created.id,
          name: g,
          city: "Voorbeeldstad",
          coordinatorEmail: `map-${counter}-${g.toLowerCase()}@example.test`,
        },
        { kind: "system" },
      )
    ).id;
  const noord = await group("Noord");
  const zuid = await group("Zuid");
  await importTestDrains(t!.db, {
    organizationId: created.id,
    createdBy: created.adminUserId,
    drains: [
      { municipalId: "D-3", longitude: 5.1745, latitude: LAT + 5 * M },
      { municipalId: "D-1", longitude: 5.1725, latitude: LAT + 5 * M, type: "kolk" },
      { municipalId: "D-2", longitude: 5.1735, latitude: LAT + 5 * M },
    ],
  });
  const rows = await t!.db
    .select({ id: drainsTable.id, municipalId: drainsTable.municipalId })
    .from(drainsTable)
    .where(eq(drainsTable.organizationId, created.id));
  const drains = Object.fromEntries(rows.map((r) => [r.municipalId, r.id]));
  const user = { kind: "user" as const, userId: created.adminUserId };
  const route = (workingGroupId: string, n: string, ids: string[]) =>
    createTransect(
      t!.db,
      {
        organizationId: created.id,
        workingGroupId,
        kind: "drain",
        name: n,
        active: true,
        route: { waypoints, line, drainIds: ids },
      },
      user,
    ).then((r) => ({ id: r.transectId }));
  // Created in reverse name order, so a sort by creation or ID would fail the order tests.
  const b = (await route(zuid, "B", [drains["D-2"]!])).id;
  const a = (await route(noord, "A", [drains["D-1"]!, drains["D-2"]!])).id;
  return { id: created.id, name, noord, zuid, drains, a, b, user };
}

const drainOf = (map: AppMap, municipalId: string) =>
  map.organizations[0]!.drains.find((d) => d.municipalId === municipalId)!;

test("appMapOrganizationIds takes memberships and admin rows, each once", () => {
  expect(
    appMapOrganizationIds({
      memberships: [m("g1", "o1"), m("g2", "o1")],
      adminOfOrganizationIds: ["o1", "o2"],
    }).sort(),
  ).toEqual(["o1", "o2"]);
});

test("a volunteer gets every drain and only their own group's routes", async () => {
  const o = await newOrg();
  const access: AppMapAccess = { memberships: [m(o.noord, o.id)], adminOfOrganizationIds: [] };
  const map = await getAppMap(t!.db, { access, organizationIds: [o.id] });
  expect(map.organizations[0]!.drains.map((d) => d.municipalId)).toEqual(["D-1", "D-2", "D-3"]);
  expect(map.organizations[0]!.transects.map((x) => x.name)).toEqual(["A"]);
  expect(drainOf(map, "D-2").transects).toEqual([
    { id: o.a, name: "A", color: expect.any(String), workingGroupName: "Noord", shown: true },
    { id: o.b, name: "B", color: expect.any(String), workingGroupName: "Zuid", shown: false },
  ]);
  expect(drainOf(map, "D-3").transects).toEqual([]);
  expect(JSON.stringify(map)).not.toContain("@");
});

test("an admin row shows every route, also of groups the admin is not in", async () => {
  const o = await newOrg();
  const access: AppMapAccess = {
    memberships: [m(o.noord, o.id)],
    adminOfOrganizationIds: [o.id],
  };
  const map = await getAppMap(t!.db, { access, organizationIds: [o.id] });
  expect(map.organizations[0]!.transects.map((x) => x.name)).toEqual(["A", "B"]);
  expect(drainOf(map, "D-2").transects.map((x) => x.shown)).toEqual([true, true]);
});

test("an inactive transect is nowhere in the answer", async () => {
  const o = await newOrg();
  const current = await getTransect(t!.db, o.b);
  await updateTransect(
    t!.db,
    { transectId: o.b, updatedAt: current!.updatedAt, patch: { active: false } },
    o.user,
  );
  const access: AppMapAccess = { memberships: [], adminOfOrganizationIds: [o.id] };
  const map = await getAppMap(t!.db, { access, organizationIds: [o.id] });
  expect(map.organizations[0]!.transects.map((x) => x.name)).toEqual(["A"]);
  expect(drainOf(map, "D-2").transects.map((x) => x.name)).toEqual(["A"]);
});

test("a switched-off group's transect is nowhere in the answer", async () => {
  const o = await newOrg();
  await updateWorkingGroup(
    t!.db,
    { workingGroupId: o.zuid, patch: { active: false } },
    { kind: "system" },
  );
  const access: AppMapAccess = { memberships: [], adminOfOrganizationIds: [o.id] };
  const map = await getAppMap(t!.db, { access, organizationIds: [o.id] });
  expect(map.organizations[0]!.transects.map((x) => x.name)).toEqual(["A"]);
  expect(drainOf(map, "D-2").transects.map((x) => x.name)).toEqual(["A"]);
});

test("the scope is per organization", async () => {
  const o1 = await newOrg();
  const o2 = await newOrg();
  const access: AppMapAccess = {
    memberships: [m(o2.noord, o2.id)],
    adminOfOrganizationIds: [o1.id],
  };
  const map = await getAppMap(t!.db, { access, organizationIds: [o1.id, o2.id] });
  const byId = (id: string) => map.organizations.find((x) => x.id === id)!;
  expect(byId(o1.id).transects.map((x) => x.name)).toEqual(["A", "B"]);
  expect(byId(o2.id).transects.map((x) => x.name)).toEqual(["A"]);
  expect(byId(o2.id).drains.find((d) => d.municipalId === "D-2")!.transects[1]!.shown).toBe(false);
});

test("an organization without drains or routes is listed with empty lists", async () => {
  counter += 1;
  const created = await createOrganization(
    t!.db,
    { name: `Leeg ${counter}`, adminEmail: `leeg-${counter}@example.test` },
    { kind: "system" },
  );
  const map = await getAppMap(t!.db, {
    access: { memberships: [], adminOfOrganizationIds: [created.id] },
    organizationIds: [created.id],
  });
  expect(map.organizations).toEqual([
    { id: created.id, name: `Leeg ${counter}`, drains: [], transects: [] },
  ]);
});

test("a route carries its working group, kind, drain count, length and line", async () => {
  const o = await newOrg();
  const map = await getAppMap(t!.db, {
    access: { memberships: [m(o.noord, o.id)], adminOfOrganizationIds: [] },
    organizationIds: [o.id],
  });
  const route = map.organizations[0]!.transects[0]!;
  expect(route).toMatchObject({
    id: o.a,
    kind: "drain",
    workingGroup: { id: o.noord, name: "Noord" },
    drainCount: 2,
  });
  expect(route.lengthM).toBeGreaterThan(0);
  expect(route.line).toEqual((await getTransect(t!.db, o.a))!.line);
  expect(map.organizations[0]!.drains[0]).toMatchObject({ type: "kolk", longitude: 5.1725 });
});

test("organizations come by name, not by creation order", async () => {
  counter += 1;
  const make = (name: string) =>
    createOrganization(
      t!.db,
      { name, adminEmail: `volgorde-${name.split(" ")[0]!.toLowerCase()}-${counter}@example.test` },
      { kind: "system" },
    );
  const zeta = await make(`Zeta ${counter}`);
  const alfa = await make(`alfa ${counter}`);
  const map = await getAppMap(t!.db, {
    access: { memberships: [], adminOfOrganizationIds: [zeta.id, alfa.id] },
    organizationIds: [zeta.id, alfa.id],
  });
  expect(map.organizations.map((o) => o.name)).toEqual([`alfa ${counter}`, `Zeta ${counter}`]);
});
