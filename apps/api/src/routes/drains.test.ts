import { createOrganization, drainChecks } from "@padvinder/db";
import { importTestDrains } from "@padvinder/db/testing";
import { v7 as uuidv7 } from "uuid";
import { afterAll, beforeAll, expect, test } from "vitest";
import { createCast, expectStatuses, type Cast, type ExpectedStatuses } from "../testing/cast";
import { createCastDrains } from "../testing/drains";
import { createTestApp, type TestApp } from "../testing/login";
import { createCastTransects } from "../testing/transects";

let ctx: TestApp;
let cast: Cast;
let drainId: string;
let foreignDrainId: string;
beforeAll(async () => {
  ctx = await createTestApp();
  cast = await createCast(ctx);
  ({ drainId, foreignDrainId } = await createCastDrains(ctx, cast));
});
afterAll(() => ctx.close());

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
const get = (url: string, headers: Record<string, string>) =>
  ctx.app.inject({ url: `/api${url}`, headers });

test("who sees an organization's drains", () =>
  expectStatuses(cast, viewers, (h) => get(`/organizations/${cast.organization.id}/drains`, h)));

test("who sees the map points", () =>
  expectStatuses(cast, viewers, (h) =>
    get(`/organizations/${cast.organization.id}/drains/map`, h),
  ));

test("who sees one drain", () =>
  expectStatuses(cast, viewers, (h) => get(`/drains/${drainId}`, h)));

test("a drain of another organization is 404 for everyone but platform admins", async () => {
  const mine = cast.members.organizationAdmin.headers;
  expect((await get(`/drains/${foreignDrainId}`, mine)).statusCode).toBe(404);
  expect((await get(`/organizations/${cast.otherOrganization.id}/drains`, mine)).statusCode).toBe(
    404,
  );
  const admin = cast.members.platformAdmin.headers;
  expect((await get(`/drains/${foreignDrainId}`, admin)).statusCode).toBe(200);
});

test("an unknown organization is 404, also for a platform admin", async () => {
  const admin = cast.members.platformAdmin.headers;
  expect((await get(`/organizations/${uuidv7()}/drains`, admin)).statusCode).toBe(404);
  expect((await get(`/organizations/${uuidv7()}/drains/map`, admin)).statusCode).toBe(404);
  expect((await get(`/drains/${uuidv7()}`, admin)).statusCode).toBe(404);
});

test("lists the drains with transects empty, and pages with nextCursor", async () => {
  const headers = cast.members.volunteer.headers;
  const url = `/organizations/${cast.organization.id}/drains`;
  const res = await get(url, headers);
  const body = JSON.parse(res.body);
  expect(body.drains.map((d: { municipalId: string }) => d.municipalId)).toEqual([
    "T-1",
    "T-2",
    "T-10",
  ]);
  expect(body.drains.every((d: { transects: unknown[] }) => d.transects.length === 0)).toBe(true);
  expect(body.matchingCount).toBe(3);
  expect(body.nextCursor).toBeNull();
  expect(res.body).not.toMatch(/original_|originalX|originalY/i);

  const map = JSON.parse((await get(`${url}/map?filter=all`, headers)).body);
  expect(map.drains).toHaveLength(3);
  expect(map.drains[0].transectColor).toBeNull();
});

test("a bad cursor is 400", async () => {
  const res = await get(
    `/organizations/${cast.organization.id}/drains?cursor=nonsense`,
    cast.members.volunteer.headers,
  );
  expect(res.statusCode).toBe(400);
  expect(JSON.parse(res.body).code).toBe("invalid_request");
});

test("an unknown query key is 400", async () => {
  const res = await get(
    `/organizations/${cast.organization.id}/drains?bogus=1`,
    cast.members.volunteer.headers,
  );
  expect(res.statusCode).toBe(400);
});

test("a foreign drain and an absent drain give the same 404 body for an organization admin", async () => {
  const mine = cast.members.organizationAdmin.headers;
  const foreign = await get(`/drains/${foreignDrainId}`, mine);
  const absent = await get(`/drains/${uuidv7()}`, mine);
  expect(foreign.statusCode).toBe(404);
  expect(absent.statusCode).toBe(404);
  expect(foreign.body).toBe(absent.body);
});

test("pages with a real cursor: no drain is skipped or repeated", async () => {
  const org = await createOrganization(
    ctx.t.db,
    { name: "Paging org", adminEmail: "paging-admin@example.test" },
    { kind: "system" },
  );
  const ids = Array.from({ length: 120 }, (_, i) => `P-${i + 1}`);
  await importTestDrains(ctx.t.db, {
    organizationId: org.id,
    createdBy: org.adminUserId,
    drains: ids.map((municipalId, i) => ({
      municipalId,
      longitude: 5.2 + i / 100_000,
      latitude: 52.2,
    })),
  });
  const headers = cast.members.platformAdmin.headers;
  const seen: string[] = [];
  let cursor: string | null = null;
  let pages = 0;
  do {
    const query: string = cursor ? `?cursor=${encodeURIComponent(cursor)}` : "";
    const res = await get(`/organizations/${org.id}/drains${query}`, headers);
    expect(res.statusCode).toBe(200);
    const body = res.json() as {
      drains: { municipalId: string }[];
      nextCursor: string | null;
    };
    seen.push(...body.drains.map((d) => d.municipalId));
    cursor = body.nextCursor;
    pages += 1;
  } while (cursor && pages < 10);
  expect(pages).toBeGreaterThanOrEqual(2);
  expect(seen).toEqual(ids);
});

const downloaders: ExpectedStatuses = {
  platformAdmin: 200,
  platformAdminUnconfirmed: "passkey_required",
  organizationAdmin: 200,
  organizationAdminUnconfirmed: "passkey_required",
  coordinator: 403,
  volunteer: 403,
  volunteerOtherGroup: 403,
  coordinatorOtherOrganization: 404,
  organizationAdminOtherOrganization: 404,
  applicant: 404,
  anonymous: 401,
};

test("who downloads the drains", () =>
  expectStatuses(cast, downloaders, (h) =>
    get(`/organizations/${cast.organization.id}/drains/download`, h),
  ));

test("the download holds the organization's drains and no name or address of a person", async () => {
  const res = await get(
    `/organizations/${cast.organization.id}/drains/download`,
    cast.members.organizationAdmin.headers,
  );
  expect(res.statusCode).toBe(200);
  expect(res.headers["content-type"]).toBe("text/csv; charset=utf-8");
  expect(res.headers["cache-control"]).toBe("no-store");
  expect(res.headers["content-disposition"]).toMatch(
    /^attachment; filename="putten-cast-organisatie-\d{4}-\d{2}-\d{2}\.csv"$/,
  );
  const lines = res.body.replace(/^\uFEFF/, "").split("\r\n");
  expect(lines.slice(1, 4).map((l) => l.split(";")[0])).toEqual(["T-1", "T-2", "T-10"]);
  expect(res.body).not.toContain("F-1");
  expect(res.body).not.toContain("Cast ");
  expect(res.body).not.toContain("@");
});

test("an unknown organization's download is 404", async () => {
  const res = await get(
    `/organizations/${uuidv7()}/drains/download`,
    cast.members.platformAdmin.headers,
  );
  expect(res.statusCode).toBe(404);
});

test("a drain lists its transects, and the map point its colour and street", async () => {
  const { transectId } = await createCastTransects(ctx, cast);
  const headers = cast.members.volunteer.headers;
  const transect = JSON.parse((await get(`/transects/${transectId}`, headers)).body);
  const onIt = { id: transectId, name: transect.name, color: transect.color };

  const one = await get(`/drains/${drainId}`, headers);
  expect(JSON.parse(one.body).transects).toEqual([onIt]);

  const list = JSON.parse(
    (await get(`/organizations/${cast.organization.id}/drains`, headers)).body,
  );
  expect(list.drains.map((d: { transects: unknown }) => d.transects)).toEqual([
    [onIt],
    [onIt],
    [onIt],
  ]);

  const map = await get(`/organizations/${cast.organization.id}/drains/map?filter=all`, headers);
  const points = JSON.parse(map.body).drains;
  expect(points.map((p: { transectColor: string }) => p.transectColor)).toEqual([
    transect.color,
    transect.color,
    transect.color,
  ]);
  expect(Object.keys(points[0])).toEqual(expect.arrayContaining(["street", "houseNumber"]));
  expect(map.body).not.toContain("@");
});

test("the download lists the transect names and still no person's name", async () => {
  const res = await get(
    `/organizations/${cast.organization.id}/drains/download`,
    cast.members.organizationAdmin.headers,
  );
  const lines = res.body.replace(/^﻿/, "").split("\r\n");
  expect(lines.slice(1, 4).map((l) => l.split(";").at(-1))).toEqual([
    "Rondje Noord",
    "Rondje Noord",
    "Rondje Noord",
  ]);
  expect(res.body).not.toContain("Cast ");
  expect(res.body).not.toContain("@");
});

test("drains carry their check status and season count; the filters due and failedThreeTimes follow it", async () => {
  const headers = cast.members.volunteer.headers;
  const url = `/organizations/${cast.organization.id}/drains`;
  const before = JSON.parse((await get(url, headers)).body) as {
    drains: { id: string; municipalId: string }[];
  };
  const idOf = Object.fromEntries(before.drains.map((d) => [d.municipalId, d.id]));
  const userId = cast.members.volunteer.userId;
  const check = (municipalId: string, minutesAgo: number, outcome: "empty" | "failed") => {
    const at = new Date(Date.now() - minutesAgo * 60_000);
    return ctx.t.db.insert(drainChecks).values({
      id: uuidv7(),
      organizationId: cast.organization.id,
      drainId: idOf[municipalId]!,
      roundId: null,
      userId,
      observedAt: at,
      receivedAt: at,
      updatedAt: at,
      outcome,
      failureReason: outcome === "failed" ? "grate_stuck" : null,
      failureText: null,
      note: null,
      location: null,
      locationAccuracyM: null,
    });
  };
  await check("T-1", 5, "empty");
  for (const minutesAgo of [4, 3, 2]) await check("T-2", minutesAgo, "failed");

  const res = await get(url, headers);
  const list = JSON.parse(res.body);
  expect(list.drains.map((d: { seasonCheckCount: number }) => d.seasonCheckCount)).toEqual([
    1, 3, 0,
  ]);
  expect(list.drains[0].checkStatus).toMatchObject({
    status: "recentlyChecked",
    failedThreeTimes: false,
  });
  expect(list.drains[1].checkStatus).toMatchObject({
    status: "due",
    lastCheckedAt: null,
    lastAttempt: { outcome: "failed", failureReason: "grate_stuck" },
    failedThreeTimes: true,
  });
  expect(list.drains[2].checkStatus).toEqual({
    status: "due",
    lastCheckedAt: null,
    lastAttempt: null,
    failedThreeTimes: false,
  });
  expect(res.body).not.toContain(userId);
  expect(res.body).not.toContain("@");

  const due = JSON.parse((await get(`${url}?filter=due`, headers)).body);
  expect(due.drains.map((d: { municipalId: string }) => d.municipalId)).toEqual(["T-2", "T-10"]);
  expect(due.matchingCount).toBe(2);
  expect(due.organizationCount).toBe(3);
  const failed = JSON.parse((await get(`${url}?filter=failedThreeTimes`, headers)).body);
  expect(failed.drains.map((d: { municipalId: string }) => d.municipalId)).toEqual(["T-2"]);
  expect(failed.matchingCount).toBe(1);

  const map = JSON.parse((await get(`${url}/map?filter=due`, headers)).body);
  expect(map.drains.map((p: { municipalId: string }) => p.municipalId)).toEqual(["T-2", "T-10"]);
  expect(map.drains[0].checkStatus).toEqual(list.drains[1].checkStatus);

  const one = JSON.parse((await get(`/drains/${idOf["T-1"]}`, headers)).body);
  expect(one.checkStatus).toEqual(list.drains[0].checkStatus);
  expect(one.seasonCheckCount).toBe(1);
});
