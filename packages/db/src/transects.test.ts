import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import pg from "pg";
import { TRANSECT_COLORS, type LineString, type TransectRoute } from "@padvinder/contracts";
import { afterAll, beforeAll, expect, test } from "vitest";
import type { CheckViewer } from "./check-people";
import { createOrganization, createWorkingGroup } from "./admin";
import type { AuditActor } from "./audit-log";
import { importTestDrains } from "./drains-testing";
import { liveEventsChannel, notify } from "./notifications";
import { auditLogEntries, drains as drainsTable, transects, users } from "./schema";
import { cellOf } from "./street-network/cells";
import { storeStreetNetwork } from "./street-network/store";
import { insertTestCheck, insertTestRound, nobodyViewer } from "./drain-checks-testing";
import { createTestDatabase, type TestDatabase } from "./testing";
import {
  createTransect,
  getTransect,
  listTransectMap,
  listTransects,
  updateTransect,
  type TransectInput,
} from "./transects";
import { buildTestLine } from "./transects-testing";

let t: TestDatabase | undefined;
let counter = 0;

/** The moment of the answers in these tests: a Monday at noon in Amsterdam. */
const NOW = new Date("2027-03-15T12:00:00+01:00");
const HOUR = 60 * 60_000;
const at = { viewer: nobodyViewer, now: NOW };

// One degree of latitude is about 111195 m on the sphere; enough to place drains in meters.
const M = 1 / 111195;
const LAT = 52.0365;
const LAT2 = 52.0375;

// Walked west to east, 5 m south of drains d1, d2 and d3; dOff lies 30 m north of it.
const line: LineString = buildTestLine([
  { longitude: 5.172, latitude: LAT },
  { longitude: 5.176, latitude: LAT },
]);
const waypoints: TransectRoute["waypoints"] = {
  type: "MultiPoint",
  coordinates: [
    [5.172, LAT],
    [5.176, LAT],
  ],
};
// Walked east to west along the made-up Beukenlaan, past d5 and then d4.
const line2: LineString = buildTestLine([
  { longitude: 5.176, latitude: LAT2 },
  { longitude: 5.172, latitude: LAT2 },
]);
const waypoints2: TransectRoute["waypoints"] = {
  type: "MultiPoint",
  coordinates: [
    [5.176, LAT2],
    [5.172, LAT2],
  ],
};

type Org = {
  organizationId: string;
  noord: string;
  zuid: string;
  user: AuditActor;
  drains: Record<string, string>;
};

let org: Org;
let other: Org;

beforeAll(async () => {
  t = await createTestDatabase();
  const node = (id: number, longitude: number, latitude: number) => ({ id, longitude, latitude });
  await storeStreetNetwork(t.db, {
    response: {
      ways: [
        {
          id: 1,
          highway: "residential",
          name: "Beukenlaan",
          nodes: [node(11, 5.17, LAT2), node(12, 5.178, LAT2)],
        },
      ],
      addresses: [],
    },
    cells: [cellOf({ longitude: 5.174, latitude: LAT2 })],
    source: "test",
  });
  org = await newOrganization(true);
  other = await newOrganization(true);
});
afterAll(async () => {
  await t?.drop();
});

async function newOrganization(withDrains = false): Promise<Org> {
  counter += 1;
  const created = await createOrganization(
    t!.db,
    { name: `Trajecten ${counter}`, adminEmail: `transects-${counter}@example.test` },
    { kind: "system" },
  );
  const group = (name: string) =>
    createWorkingGroup(
      t!.db,
      {
        organizationId: created.id,
        name,
        city: "Voorbeeldstad",
        coordinatorEmail: `transects-${counter}-${name.toLowerCase()}@example.test`,
      },
      { kind: "system" },
    );
  const noord = (await group("Noord")).id;
  const zuid = (await group("Zuid")).id;
  let drains: Record<string, string> = {};
  if (withDrains) {
    await importTestDrains(t!.db, {
      organizationId: created.id,
      createdBy: created.adminUserId,
      drains: [
        { municipalId: "d1", longitude: 5.1725, latitude: LAT + 5 * M },
        { municipalId: "d2", longitude: 5.1735, latitude: LAT + 5 * M },
        { municipalId: "d3", longitude: 5.1745, latitude: LAT + 5 * M },
        { municipalId: "dOff", longitude: 5.175, latitude: LAT + 30 * M },
        { municipalId: "d4", longitude: 5.173, latitude: LAT2 + 3 * M },
        { municipalId: "d5", longitude: 5.175, latitude: LAT2 + 3 * M },
      ],
    });
    const rows = await t!.db
      .select({ id: drainsTable.id, municipalId: drainsTable.municipalId })
      .from(drainsTable)
      .where(eq(drainsTable.organizationId, created.id));
    drains = Object.fromEntries(rows.map((r) => [r.municipalId, r.id]));
  }
  return {
    organizationId: created.id,
    noord,
    zuid,
    user: { kind: "user", userId: created.adminUserId },
    drains,
  };
}

function nextName(prefix = "Traject") {
  counter += 1;
  return `${prefix} ${counter}`;
}

function create(o: Org, input: Partial<TransectInput> = {}) {
  return createTransect(
    t!.db,
    {
      organizationId: o.organizationId,
      workingGroupId: o.noord,
      kind: "drain",
      name: nextName(),
      active: true,
      route: { waypoints, line, drainIds: [] },
      ...input,
    },
    o.user,
  );
}

async function current(transectId: string) {
  const transect = await getTransect(t!.db, transectId, at);
  if (!transect) throw new Error("transect missing");
  return transect;
}

const auditOf = (transectId: string) =>
  t!.db
    .select()
    .from(auditLogEntries)
    .where(eq(auditLogEntries.subjectId, transectId))
    .orderBy(auditLogEntries.occurredAt, auditLogEntries.id);

const transectsOf = (organizationId: string) =>
  t!.db.select().from(transects).where(eq(transects.organizationId, organizationId));

async function listen() {
  const listener = new pg.Client({ connectionString: t!.url });
  await listener.connect();
  const received: { type: string; organizationId?: string }[] = [];
  listener.on("notification", (m) => received.push(JSON.parse(m.payload ?? "")));
  await listener.query(`LISTEN ${liveEventsChannel.name}`);
  let marker = 0;
  return {
    async drain() {
      const beatAt = new Date(Date.UTC(2027, 3, 1, 12, 0, marker++)).toISOString();
      await t!.db.transaction((tx) =>
        notify(tx, liveEventsChannel, { type: "worker-heartbeat", beatAt }),
      );
      for (let i = 0; i < 100; i++) {
        const at = received.findIndex((e) => e.type === "worker-heartbeat");
        if (at >= 0) return received.splice(0, at + 1).slice(0, at);
        await new Promise((r) => setTimeout(r, 50));
      }
      throw new Error("marker did not arrive");
    },
    close: () => listener.end(),
  };
}

test("a new transect gets its drains in walking order, its length, a colour, one audit entry and one event", async () => {
  // A fresh organization: the colour depends on the organization's other transects.
  const org = await newOrganization(true);
  const d = org.drains;
  const events = await listen();
  const { transectId } = await createTransect(
    t!.db,
    {
      organizationId: org.organizationId,
      workingGroupId: org.noord,
      kind: "drain",
      name: " Rondje  Noord ",
      active: true,
      route: { waypoints, line, drainIds: [d.d3!, d.d1!, d.d2!] },
    },
    org.user,
  );
  const transect = await current(transectId);
  expect(transect).toMatchObject({
    id: transectId,
    organizationId: org.organizationId,
    workingGroupId: org.noord,
    workingGroup: { id: org.noord, name: "Noord" },
    name: "Rondje Noord",
    color: "#1e88e5",
    kind: "drain",
    active: true,
    line,
    waypoints,
    drains: [
      { id: d.d1, municipalId: "d1", position: 1, alongLine: true },
      { id: d.d2, position: 2, alongLine: true },
      { id: d.d3, position: 3, alongLine: true },
    ],
  });
  // 4 km of degrees at 52° north is about 274 m, plus 20 m at each end.
  expect(transect.lengthM).toBeGreaterThan(300);
  expect(transect.lengthM).toBeLessThan(330);
  expect(transect.updatedAt).toMatch(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{6}Z$/);
  expect(await auditOf(transectId)).toEqual([
    expect.objectContaining({
      action: "transect.created",
      subjectType: "transect",
      organizationId: org.organizationId,
      actorUserId: (org.user as { userId: string }).userId,
      details: {
        transectName: "Rondje Noord",
        workingGroupId: org.noord,
        kind: "drain",
        drainCount: 3,
      },
    }),
  ]);
  expect(await events.drain()).toEqual([
    { type: "transects-changed", organizationId: org.organizationId },
  ]);
  await events.close();
});

test("names are unique per working group regardless of capitals; the same name in another group is fine", async () => {
  const o = await newOrganization();
  await create(o, { name: "Rondje Noord" });
  await expect(create(o, { name: "rondje noord" })).rejects.toMatchObject({ code: "name_taken" });
  await expect(create(o, { name: "rondje noord", workingGroupId: o.zuid })).resolves.toEqual({
    transectId: expect.any(String),
  });
});

test("the second transect takes the next colour; after eight the least used", async () => {
  const o = await newOrganization();
  const colors: string[] = [];
  for (let i = 0; i < 10; i++) {
    const { transectId } = await create(o);
    colors.push((await current(transectId)).color);
  }
  expect(colors).toEqual([...TRANSECT_COLORS, TRANSECT_COLORS[0], TRANSECT_COLORS[1]]);

  // A colour nobody uses any more comes first again.
  const o2 = await newOrganization();
  await create(o2);
  await create(o2);
  await t!.db
    .update(transects)
    .set({ color: TRANSECT_COLORS[1] })
    .where(eq(transects.organizationId, o2.organizationId));
  const { transectId } = await create(o2);
  expect((await current(transectId)).color).toBe(TRANSECT_COLORS[0]);
});

test("a drain not along the line is refused with its index, and nothing is written", async () => {
  const d = org.drains;
  const before = (await transectsOf(org.organizationId)).length;
  await expect(
    create(org, { route: { waypoints, line, drainIds: [d.d1!, d.dOff!, d.d2!] } }),
  ).rejects.toMatchObject({ code: "drain_not_along_line", indexes: [1] });
  expect(await transectsOf(org.organizationId)).toHaveLength(before);
});

test("a drain of another organization is unknown, with its index", async () => {
  const d = org.drains;
  await expect(
    create(org, {
      route: { waypoints, line, drainIds: [d.d1!, other.drains.d2!, randomUUID(), d.dOff!] },
    }),
  ).rejects.toMatchObject({ code: "unknown_drains", indexes: [1, 2] });
});

test("a line without length is refused", async () => {
  const point = {
    type: "LineString" as const,
    coordinates: [line.coordinates[0]!, line.coordinates[0]!],
  };
  await expect(
    create(org, { route: { waypoints, line: point, drainIds: [] } }),
  ).rejects.toMatchObject({ code: "invalid_line", line: "empty" });
});

test("a working group of another organization is refused", async () => {
  await expect(create(org, { workingGroupId: other.noord })).rejects.toMatchObject({
    code: "working_group_not_found",
  });
  await expect(create(org, { workingGroupId: randomUUID() })).rejects.toMatchObject({
    code: "working_group_not_found",
  });
  const { transectId } = await create(org);
  await expect(
    updateTransect(
      t!.db,
      {
        transectId,
        updatedAt: (await current(transectId)).updatedAt,
        patch: { workingGroupId: other.noord },
      },
      org.user,
    ),
  ).rejects.toMatchObject({ code: "working_group_not_found" });
});

test("an unknown transect is transect_not_found", async () => {
  await expect(
    updateTransect(
      t!.db,
      { transectId: randomUUID(), updatedAt: new Date().toISOString(), patch: { name: "X" } },
      org.user,
    ),
  ).rejects.toMatchObject({ code: "transect_not_found" });
});

test("an update writes only what changed, with its audit details", async () => {
  const name = nextName();
  const { transectId } = await create(org, { name });
  const before = await current(transectId);
  const events = await listen();
  const result = await updateTransect(
    t!.db,
    { transectId, updatedAt: before.updatedAt, patch: { name: "Nieuwe  naam" } },
    org.user,
  );
  expect(result).toEqual({ changed: true });
  const after = await current(transectId);
  expect(after).toMatchObject({ name: "Nieuwe naam", workingGroupId: org.noord, active: true });
  expect(after.updatedAt).not.toBe(before.updatedAt);
  const entries = await auditOf(transectId);
  expect(entries).toHaveLength(2);
  expect(entries[1]).toMatchObject({
    action: "transect.updated",
    details: { transectNameFrom: name, transectNameTo: "Nieuwe naam", workingGroupId: org.noord },
  });
  expect(await events.drain()).toEqual([
    { type: "transects-changed", organizationId: org.organizationId },
  ]);
  await events.close();
});

test("moving to another group and switching off write updated and deactivated", async () => {
  const { transectId } = await create(org);
  const before = await current(transectId);
  const events = await listen();
  await updateTransect(
    t!.db,
    { transectId, updatedAt: before.updatedAt, patch: { workingGroupId: org.zuid, active: false } },
    org.user,
  );
  expect(await current(transectId)).toMatchObject({
    workingGroupId: org.zuid,
    workingGroup: { id: org.zuid, name: "Zuid" },
    active: false,
  });
  const entries = await auditOf(transectId);
  expect(entries.slice(1).map((e) => [e.action, e.details])).toEqual([
    [
      "transect.updated",
      { workingGroupFrom: org.noord, workingGroupTo: org.zuid, workingGroupId: org.zuid },
    ],
    ["transect.deactivated", { workingGroupId: org.zuid }],
  ]);

  await updateTransect(
    t!.db,
    { transectId, updatedAt: (await current(transectId)).updatedAt, patch: { active: true } },
    org.user,
  );
  expect((await auditOf(transectId)).slice(3).map((e) => [e.action, e.details])).toEqual([
    ["transect.activated", { workingGroupId: org.zuid }],
  ]);
  expect(await events.drain()).toEqual([
    { type: "transects-changed", organizationId: org.organizationId },
    { type: "transects-changed", organizationId: org.organizationId },
  ]);
  await events.close();
});

test("a stale updatedAt is transect_changed and changes nothing", async () => {
  const { transectId } = await create(org);
  const first = await current(transectId);
  await updateTransect(
    t!.db,
    { transectId, updatedAt: first.updatedAt, patch: { name: nextName("Eerste") } },
    org.user,
  );
  const saved = await current(transectId);
  const events = await listen();
  await expect(
    updateTransect(
      t!.db,
      {
        transectId,
        updatedAt: first.updatedAt,
        patch: { name: nextName("Tweede"), active: false },
      },
      org.user,
    ),
  ).rejects.toMatchObject({ code: "transect_changed" });
  expect(await current(transectId)).toEqual(saved);
  expect(await auditOf(transectId)).toHaveLength(2);
  expect(await events.drain()).toEqual([]);
  await events.close();
});

test("the same body twice is 200 both times", async () => {
  const { transectId } = await create(org);
  const { updatedAt } = await current(transectId);
  const input = { transectId, updatedAt, patch: { name: nextName("B") } };
  expect(await updateTransect(t!.db, input, org.user)).toEqual({ changed: true });
  // The stored updatedAt moved on, so this one is stale now; nothing differs, so no conflict.
  expect(await updateTransect(t!.db, input, org.user)).toEqual({ changed: false });
  expect(await auditOf(transectId)).toHaveLength(2);
});

test("a save that changes nothing writes no audit entry and sends no event", async () => {
  const d = org.drains;
  const route = { waypoints, line, drainIds: [d.d2!, d.d1!] };
  const { transectId } = await create(org, { route });
  const before = await current(transectId);
  const events = await listen();
  const result = await updateTransect(
    t!.db,
    {
      transectId,
      updatedAt: "2020-01-01T00:00:00.000000Z",
      patch: { name: before.name, workingGroupId: org.noord, active: true, route },
    },
    org.user,
  );
  expect(result).toEqual({ changed: false });
  expect(await current(transectId)).toEqual(before);
  expect(await auditOf(transectId)).toHaveLength(1);
  expect(await events.drain()).toEqual([]);
  await events.close();
});

test("a rename leaves a drain that is no longer along the line alone", async () => {
  const o = await newOrganization(true);
  const d = o.drains;
  const route = { waypoints, line, drainIds: [d.d1!, d.d2!] };
  const { transectId } = await create(o, { route });
  // As an import would: d2 moves 30 m north, away from the line.
  await t!.db
    .update(drainsTable)
    .set({ location: { x: 5.1735, y: LAT + 30 * M } })
    .where(eq(drainsTable.id, d.d2!));
  const before = await current(transectId);
  expect(before.drains.map((x) => [x.id, x.alongLine])).toEqual([
    [d.d1, true],
    [d.d2, false],
  ]);
  await expect(
    updateTransect(
      t!.db,
      { transectId, updatedAt: before.updatedAt, patch: { name: nextName("Hernoemd") } },
      o.user,
    ),
  ).resolves.toEqual({ changed: true });
  await expect(
    updateTransect(
      t!.db,
      { transectId, updatedAt: (await current(transectId)).updatedAt, patch: { route } },
      o.user,
    ),
  ).rejects.toMatchObject({ code: "drain_not_along_line", indexes: [1] });
});

test("a new route replaces the drains and recomputes the order and the street runs", async () => {
  const d = org.drains;
  const { transectId } = await create(org, {
    route: { waypoints, line, drainIds: [d.d1!, d.d2!] },
  });
  const before = await current(transectId);
  const runsOf = async () =>
    (
      await t!.db
        .select({ streetRuns: transects.streetRuns })
        .from(transects)
        .where(eq(transects.id, transectId))
    )[0]!.streetRuns as { name: string | null }[];
  expect((await runsOf()).map((r) => r.name)).toEqual([null]);

  const events = await listen();
  await updateTransect(
    t!.db,
    {
      transectId,
      updatedAt: before.updatedAt,
      patch: { route: { waypoints: waypoints2, line: line2, drainIds: [d.d4!, d.d5!] } },
    },
    org.user,
  );
  const after = await current(transectId);
  expect(after.drains.map((x) => [x.id, x.position])).toEqual([
    [d.d5, 1],
    [d.d4, 2],
  ]);
  expect(after.line).toEqual(line2);
  expect(after.waypoints).toEqual(waypoints2);
  expect((await runsOf()).map((r) => r.name)).toContain("Beukenlaan");
  expect((await auditOf(transectId)).slice(1).map((e) => [e.action, e.details])).toEqual([
    ["transect.updated", { routeChanged: true, workingGroupId: org.noord }],
  ]);
  expect(await events.drain()).toEqual([
    { type: "transects-changed", organizationId: org.organizationId },
  ]);
  await events.close();
});

test("the detail lists the drains along the line that are not on it", async () => {
  const d = org.drains;
  const { transectId } = await create(org, { route: { waypoints, line, drainIds: [d.d2!] } });
  const transect = await current(transectId);
  expect(transect.drains.map((x) => x.id)).toEqual([d.d2]);
  expect(transect.alongDrains).toEqual([
    expect.objectContaining({ id: d.d1, municipalId: "d1", position: null, alongLine: true }),
    expect.objectContaining({ id: d.d3, municipalId: "d3", position: null, alongLine: true }),
  ]);
  expect(transect.alongDrains[0]!.longitude).toBeCloseTo(5.1725, 6);
});

test("the list pages by name in Dutch order, filters by search and group, and keeps inactive transects", async () => {
  const o = await newOrganization();
  const ids: Record<string, string> = {};
  for (const [name, group, active] of [
    ["Zwaluw", o.noord, true],
    ["aal", o.noord, true],
    ["Éénhoorn", o.zuid, false],
    ["Bever_1", o.noord, true],
  ] as const) {
    ids[name] = (await create(o, { name, workingGroupId: group, active })).transectId;
  }
  const first = await listTransects(t!.db, {
    ...at,
    organizationId: o.organizationId,
    pageSize: 2,
  });
  expect(first.transects.map((x) => x.name)).toEqual(["aal", "Bever_1"]);
  expect(first.matchingCount).toBe(4);
  expect(first.nextCursor).not.toBeNull();
  const second = await listTransects(t!.db, {
    ...at,
    organizationId: o.organizationId,
    pageSize: 2,
    cursor: first.nextCursor!,
  });
  expect(second.transects.map((x) => x.name)).toEqual(["Éénhoorn", "Zwaluw"]);
  expect(second.nextCursor).toBeNull();
  expect(second.transects[0]).toEqual({
    id: ids["Éénhoorn"],
    name: "Éénhoorn",
    kind: "drain",
    color: expect.any(String),
    active: false,
    workingGroup: { id: o.zuid, name: "Zuid" },
    drainCount: 0,
    lengthM: expect.any(Number),
    checkStatus: { status: "due", decidingAttemptAt: null },
    runningRounds: [],
  });

  const search = (q: string) =>
    listTransects(t!.db, {
      ...at,
      organizationId: o.organizationId,
      search: q,
      pageSize: 10,
    });
  expect((await search("AL")).transects.map((x) => x.name)).toEqual(["aal", "Zwaluw"]);
  expect((await search("_")).transects.map((x) => x.name)).toEqual(["Bever_1"]);
  expect((await search("%")).matchingCount).toBe(0);
  const zuid = await listTransects(t!.db, {
    ...at,
    organizationId: o.organizationId,
    workingGroupId: o.zuid,
    pageSize: 10,
  });
  expect(zuid.transects.map((x) => x.name)).toEqual(["Éénhoorn"]);
  expect(zuid.matchingCount).toBe(1);
});

test("the list counts the drains of each transect", async () => {
  const o = await newOrganization(true);
  const d = o.drains;
  await create(o, { route: { waypoints, line, drainIds: [d.d1!, d.d3!] } });
  const list = await listTransects(t!.db, {
    ...at,
    organizationId: o.organizationId,
    pageSize: 10,
  });
  expect(list.transects.map((x) => x.drainCount)).toEqual([2]);
});

test("the map lists every match with its line; status active leaves out the switched-off ones", async () => {
  const o = await newOrganization();
  await create(o, { name: "Aan", active: true });
  await create(o, { name: "Uit", active: false });
  await create(o, { name: "Elders", workingGroupId: o.zuid });
  const all = await listTransectMap(t!.db, {
    ...at,
    organizationId: o.organizationId,
    status: "all",
  });
  expect(all.map((x) => x.name)).toEqual(["Aan", "Elders", "Uit"]);
  expect(all[0]!.line).toEqual(line);
  const active = await listTransectMap(t!.db, {
    ...at,
    organizationId: o.organizationId,
    status: "active",
  });
  expect(active.map((x) => x.name)).toEqual(["Aan", "Elders"]);
  const noord = await listTransectMap(t!.db, {
    ...at,
    organizationId: o.organizationId,
    workingGroupId: o.noord,
    search: "a",
    status: "all",
  });
  expect(noord.map((x) => x.name)).toEqual(["Aan"]);
});

test("never lists a transect of another organization", async () => {
  const o = await newOrganization();
  const elsewhere = await newOrganization();
  await create(elsewhere, { name: "Vreemd" });
  expect(
    (
      await listTransects(t!.db, {
        ...at,
        organizationId: o.organizationId,
        pageSize: 10,
      })
    ).transects,
  ).toEqual([]);
  expect(
    await listTransectMap(t!.db, {
      ...at,
      organizationId: o.organizationId,
      status: "all",
    }),
  ).toEqual([]);
  expect(
    await listTransects(t!.db, {
      ...at,
      organizationId: o.organizationId,
      workingGroupId: elsewhere.noord,
      pageSize: 10,
    }),
  ).toMatchObject({ transects: [], matchingCount: 0 });
});

async function newUser(name: string): Promise<string> {
  counter += 1;
  const [user] = await t!.db
    .insert(users)
    .values({ name, email: `transects-user-${counter}@example.test` })
    .returning({ id: users.id });
  return user!.id;
}

test("a route's status follows the newest attempt of each of its drains", async () => {
  const o = await newOrganization(true);
  const d = o.drains;
  const someone = await newUser("Iemand");
  // Both drains of Gedaan were attempted last night, one of them failed; d3 of Half never was.
  const lastNight = new Date("2027-03-14T21:00:00+01:00");
  await insertTestCheck(t!.db, {
    organizationId: o.organizationId,
    drainId: d.d1!,
    userId: someone,
    observedAt: new Date(lastNight.getTime() + HOUR / 6),
    outcome: "empty",
  });
  await insertTestCheck(t!.db, {
    organizationId: o.organizationId,
    drainId: d.d2!,
    userId: someone,
    observedAt: lastNight,
    outcome: "failed",
  });
  const gedaan = (
    await create(o, { name: "Gedaan", route: { waypoints, line, drainIds: [d.d1!, d.d2!] } })
  ).transectId;
  const half = (
    await create(o, { name: "Half", route: { waypoints, line, drainIds: [d.d1!, d.d3!] } })
  ).transectId;
  const recent = { status: "recentlyChecked", decidingAttemptAt: lastNight.toISOString() };
  const due = { status: "due", decidingAttemptAt: null };

  const list = await listTransects(t!.db, { ...at, organizationId: o.organizationId });
  expect(list.transects.map((x) => [x.name, x.checkStatus, x.runningRounds])).toEqual([
    ["Gedaan", recent, []],
    ["Half", due, []],
  ]);
  const map = await listTransectMap(t!.db, {
    ...at,
    organizationId: o.organizationId,
    status: "all",
  });
  expect(map.map((x) => [x.name, x.checkStatus, x.runningRounds])).toEqual([
    ["Gedaan", recent, []],
    ["Half", due, []],
  ]);
  expect(await getTransect(t!.db, gedaan, at)).toMatchObject({
    checkStatus: recent,
    runningRounds: [],
  });
  expect(await getTransect(t!.db, half, at)).toMatchObject({ checkStatus: due });
});

test("two running rounds on a route are both listed, oldest first, and make it beingWalked", async () => {
  const o = await newOrganization(true);
  const d = o.drains;
  const transectId = (
    await create(o, { name: "Samen", route: { waypoints, line, drainIds: [d.d1!] } })
  ).transectId;
  const me = await newUser("Ik");
  const other = await newUser("Ander");
  // Started later but stored first, so an order by insertion or ID would fail.
  const later = await insertTestRound(t!.db, {
    organizationId: o.organizationId,
    transectId,
    userId: me,
    startedAt: new Date(NOW.getTime() - HOUR / 2),
  });
  const earlier = await insertTestRound(t!.db, {
    organizationId: o.organizationId,
    transectId,
    userId: other,
    startedAt: new Date(NOW.getTime() - HOUR),
  });
  await insertTestRound(t!.db, {
    organizationId: o.organizationId,
    transectId,
    userId: other,
    startedAt: new Date(NOW.getTime() - 3 * HOUR),
    endedAt: new Date(NOW.getTime() - 2 * HOUR),
  });
  // An admin of the organization sees both names.
  const viewer: CheckViewer = {
    userId: me,
    memberships: [],
    adminOfOrganizationIds: [o.organizationId],
    isPlatformAdmin: false,
  };
  const expected = {
    checkStatus: { status: "beingWalked", decidingAttemptAt: null },
    runningRounds: [
      {
        id: earlier,
        startedAt: new Date(NOW.getTime() - HOUR).toISOString(),
        isOwn: false,
        person: { kind: "named", name: "Ander" },
      },
      {
        id: later,
        startedAt: new Date(NOW.getTime() - HOUR / 2).toISOString(),
        isOwn: true,
        person: { kind: "named", name: "Ik" },
      },
    ],
  };
  const seenBy = { viewer, now: NOW };
  const list = await listTransects(t!.db, { ...seenBy, organizationId: o.organizationId });
  expect(list.transects[0]).toMatchObject(expected);
  const map = await listTransectMap(t!.db, {
    ...seenBy,
    organizationId: o.organizationId,
    status: "all",
  });
  expect(map[0]).toMatchObject(expected);
  expect(await getTransect(t!.db, transectId, seenBy)).toMatchObject(expected);
  // Someone outside the organization's groups and admins learns no name.
  const outsider = JSON.stringify(await getTransect(t!.db, transectId, at));
  expect(outsider).not.toContain("Ander");
  expect(outsider).not.toContain("Ik");
});
