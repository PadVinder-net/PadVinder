import { drains, failDrainImport, getDrainImportErrorLog } from "@padvinder/db";
import { eq } from "drizzle-orm";
import { v7 as uuidv7 } from "uuid";
import { afterAll, beforeAll, expect, test } from "vitest";
import { createCast, expectStatuses, type Cast, type ExpectedStatuses } from "../testing/cast";
import { multipartBody, readyImport } from "../testing/drains";
import { createTestApp, type TestApp } from "../testing/login";
import { stampSession } from "../testing/passkeys";
import { createCastTransects } from "../testing/transects";

let ctx: TestApp;
let cast: Cast;
beforeAll(async () => {
  ctx = await createTestApp();
  cast = await createCast(ctx);
});
afterAll(() => ctx.close());

const file = (features: { id?: string; x: number; y: number }[]) =>
  JSON.stringify({
    type: "FeatureCollection",
    features: features.map((f) => ({
      type: "Feature",
      properties: f.id === undefined ? {} : { id: f.id },
      geometry: { type: "Point", coordinates: [f.x, f.y] },
    })),
  });
const wgs84File = file([{ id: "U-1", x: 5.171, y: 52.031 }]);

const upload = async (
  headers: Record<string, string>,
  parts: Parameters<typeof multipartBody>[0],
  organizationId = cast.organization.id,
) => {
  const body = await multipartBody(parts);
  return ctx.app.inject({
    method: "POST",
    url: `/api/organizations/${organizationId}/drain-imports`,
    payload: body.payload,
    headers: { ...headers, ...body.headers },
  });
};
const adminHeaders = () => cast.members.organizationAdmin.headers;
const get = (url: string, headers: Record<string, string>) =>
  ctx.app.inject({ url: `/api${url}`, headers });
const post = (url: string, headers: Record<string, string>) =>
  ctx.app.inject({ method: "POST", url: `/api${url}`, headers });

const adminsOnly = (ok: number): ExpectedStatuses => ({
  platformAdmin: ok,
  platformAdminUnconfirmed: "passkey_required",
  organizationAdmin: ok,
  organizationAdminUnconfirmed: "passkey_required",
  coordinator: 403,
  volunteer: 403,
  volunteerOtherGroup: 403,
  coordinatorOtherOrganization: 404,
  organizationAdminOtherOrganization: 404,
  applicant: 404,
  anonymous: 401,
});

test("who uploads an import", () =>
  expectStatuses(cast, adminsOnly(201), (headers) =>
    upload(headers, { file: { name: "putten.geojson", content: wgs84File }, srid: "4326" }),
  ));

test("who reads an import, its rows and its map", async () => {
  const id = await readyImport(ctx, cast.organization.id, adminHeaders().cookie, [
    { municipalId: "R-1", longitude: 5.1, latitude: 52.1 },
  ]);
  await expectStatuses(cast, adminsOnly(200), (h) => get(`/drain-imports/${id}`, h));
  await expectStatuses(cast, adminsOnly(200), (h) => get(`/drain-imports/${id}/rows`, h));
  await expectStatuses(cast, adminsOnly(200), (h) => get(`/drain-imports/${id}/map`, h));
});

test("who retries and discards", async () => {
  const id = await readyImport(ctx, cast.organization.id, adminHeaders().cookie, [
    { municipalId: "D-1", longitude: 5.1, latitude: 52.1 },
  ]);
  await expectStatuses(cast, adminsOnly(200), (h) => post(`/drain-imports/${id}/retry`, h));
  await expectStatuses(cast, adminsOnly(200), (h) => post(`/drain-imports/${id}/discard`, h));
});

test("who applies, and an admin confirmed 11 minutes ago must confirm again", async () => {
  const id = await readyImport(ctx, cast.organization.id, adminHeaders().cookie, [
    { municipalId: "A-1", longitude: 5.1, latitude: 52.1 },
  ]);
  await expectStatuses(cast, adminsOnly(200), (h) => post(`/drain-imports/${id}/apply`, h));
  await stampSession(ctx, adminHeaders().cookie, new Date(Date.now() - 11 * 60_000));
  expect((await post(`/drain-imports/${id}/apply`, adminHeaders())).json().code).toBe(
    "passkey_required",
  );
  expect((await get(`/drain-imports/${id}`, adminHeaders())).statusCode).toBe(200);
  await stampSession(ctx, adminHeaders().cookie, new Date());
});

test("an srid written as a float or in hex is 400 at srid", async () => {
  for (const srid of ["4.326e3", "0x10E6", "4326.0", " 4326x"]) {
    const response = await upload(adminHeaders(), {
      file: { name: "putten.geojson", content: wgs84File },
      srid,
    });
    expect(response.statusCode, srid).toBe(400);
    expect(response.json()).toMatchObject({ code: "invalid_request", issues: [{ path: "srid" }] });
  }
});

test("discard and retry on an applied import are 409 import_closed", async () => {
  const id = await readyImport(ctx, cast.organization.id, adminHeaders().cookie, [
    { municipalId: "C-1", longitude: 5.1, latitude: 52.1 },
  ]);
  expect((await post(`/drain-imports/${id}/apply`, adminHeaders())).statusCode).toBe(200);
  for (const action of ["discard", "retry"]) {
    const response = await post(`/drain-imports/${id}/${action}`, adminHeaders());
    expect(response.statusCode, action).toBe(409);
    expect(response.json().code).toBe("import_closed");
  }
});

test("an upload queues one drain import job and stores nothing else", async () => {
  const before = ctx.drainImportQueue.jobs.length;
  const response = await upload(adminHeaders(), {
    file: { name: "putten.geojson", content: wgs84File },
    srid: "4326",
  });
  expect(response.statusCode).toBe(201);
  expect(ctx.drainImportQueue.jobs.length).toBe(before + 1);
  expect(
    await ctx.t.db.select({ id: drains.id }).from(drains).where(eq(drains.municipalId, "U-1")),
  ).toEqual([]);
});

test("a refused file answers every bad row and stores nothing", async () => {
  const bad = file([
    { id: "X-1", x: 5.1, y: 52.1 },
    { x: 5.1, y: 52.1 },
    { id: "X-1", x: 5.2, y: 52.2 },
  ]);
  const before = ctx.drainImportQueue.jobs.length;
  const response = await upload(adminHeaders(), {
    file: { name: "kapot.geojson", content: bad },
    srid: "4326",
  });
  expect(response.statusCode).toBe(400);
  const body = response.json() as { code: string; issues: { path: string; code: string }[] };
  expect(body.code).toBe("invalid_drain_file");
  expect(body.issues.map((i) => i.code)).toContain("missing_id");
  expect(body.issues.some((i) => i.path === "features.1.properties.id")).toBe(true);
  expect(ctx.drainImportQueue.jobs.length).toBe(before);
});

test("a request without a file is 400 invalid_drain_file", async () => {
  const response = await upload(adminHeaders(), { srid: "4326" });
  expect(response.statusCode).toBe(400);
  expect(response.json()).toMatchObject({
    code: "invalid_drain_file",
    issues: [{ path: "file", code: "not_geojson" }],
  });
});

test("a file without a coordinate system and without srid is 400 coordinate_system_required", async () => {
  const response = await upload(adminHeaders(), {
    file: { name: "putten.geojson", content: wgs84File },
  });
  expect(response.statusCode).toBe(400);
  expect(response.json().code).toBe("coordinate_system_required");
});

test("a file over 10 MB is refused as too large", async () => {
  const response = await upload(adminHeaders(), {
    file: { name: "groot.geojson", content: Buffer.alloc(10 * 1024 * 1024 + 10, 32) },
    srid: "4326",
  });
  expect(response.statusCode).toBe(400);
  expect(response.json()).toMatchObject({
    code: "invalid_drain_file",
    issues: [{ path: "file", code: "too_large" }],
  });
});

test("an unsupported srid is 400 invalid_request at srid", async () => {
  const response = await upload(adminHeaders(), {
    file: { name: "putten.geojson", content: wgs84File },
    srid: "3857",
  });
  expect(response.statusCode).toBe(400);
  expect(response.json()).toMatchObject({
    code: "invalid_request",
    issues: [{ path: "srid" }],
  });
});

test("an unknown organization is 404, also for a platform admin", async () => {
  const response = await upload(
    cast.members.platformAdmin.headers,
    { file: { name: "putten.geojson", content: wgs84File }, srid: "4326" },
    uuidv7(),
  );
  expect(response.statusCode).toBe(404);
  expect((await get(`/drain-imports/${uuidv7()}`, adminHeaders())).statusCode).toBe(404);
});

test("the import shows its stage while preparing, and counts when ready", async () => {
  const created = await upload(adminHeaders(), {
    file: { name: "putten.geojson", content: file([{ id: "S-1", x: 5.1, y: 52.1 }]) },
    srid: "4326",
  });
  const { id } = created.json() as { id: string };
  const preparing = (await get(`/drain-imports/${id}`, adminHeaders())).json();
  expect(preparing).toMatchObject({ status: "preparing", stage: "fetching_streets", counts: null });
  const rows = (await get(`/drain-imports/${id}/rows`, adminHeaders())).json();
  expect(rows).toEqual({ rows: [], nextCursor: null });
  expect((await get(`/drain-imports/${id}/map`, adminHeaders())).json()).toEqual({ changes: [] });

  const ready = await readyImport(ctx, cast.organization.id, adminHeaders().cookie, [
    { municipalId: "S-2", longitude: 5.1, latitude: 52.1 },
  ]);
  const body = (await get(`/drain-imports/${ready}`, adminHeaders())).json();
  expect(body.status).toBe("ready");
  expect(body.stage).toBeNull();
  expect(body.counts.new).toBe(1);
  expect(body.counts.all).toBe(
    body.counts.new + body.counts.changed + body.counts.unchanged + body.counts.missing,
  );
});

test("applying twice answers the same result; a second import applied after the first is outdated", async () => {
  const orgId = cast.otherOrganization.id;
  const platform = cast.members.platformAdmin.headers;
  const first = await readyImport(ctx, orgId, platform.cookie, [
    { municipalId: "P-1", longitude: 5.1, latitude: 52.1 },
  ]);
  const second = await readyImport(ctx, orgId, platform.cookie, [
    { municipalId: "P-2", longitude: 5.2, latitude: 52.2 },
  ]);
  const a = await post(`/drain-imports/${first}/apply`, platform);
  expect(a.statusCode).toBe(200);
  const b = await post(`/drain-imports/${first}/apply`, platform);
  expect(b.statusCode).toBe(200);
  expect(b.json()).toEqual(a.json());
  expect(a.json().status).toBe("applied");
  const outdated = await post(`/drain-imports/${second}/apply`, platform);
  expect(outdated.statusCode).toBe(409);
  expect(outdated.json().code).toBe("import_outdated");
});

test("applying an import that is still preparing is 409 import_not_ready; after discarding, 409 import_closed", async () => {
  const created = await upload(adminHeaders(), {
    file: { name: "putten.geojson", content: file([{ id: "N-1", x: 5.1, y: 52.1 }]) },
    srid: "4326",
  });
  const { id } = created.json() as { id: string };
  const notReady = await post(`/drain-imports/${id}/apply`, adminHeaders());
  expect(notReady.statusCode).toBe(409);
  expect(notReady.json().code).toBe("import_not_ready");
  expect((await post(`/drain-imports/${id}/discard`, adminHeaders())).statusCode).toBe(200);
  expect((await post(`/drain-imports/${id}/discard`, adminHeaders())).statusCode).toBe(200);
  const closed = await post(`/drain-imports/${id}/apply`, adminHeaders());
  expect(closed.statusCode).toBe(409);
  expect(closed.json().code).toBe("import_closed");
  expect((await post(`/drain-imports/${id}/retry`, adminHeaders())).json().code).toBe(
    "import_closed",
  );
});

test("the raw JSON of an import holds no address, no name and no coordinates", async () => {
  const id = await readyImport(ctx, cast.organization.id, adminHeaders().cookie, [
    { municipalId: "J-1", longitude: 5.1, latitude: 52.1 },
  ]);
  const raw = (await get(`/drain-imports/${id}`, adminHeaders())).body;
  expect(raw).not.toContain("@");
  expect(raw).not.toContain("createdBy");
  expect(raw).not.toContain("original_x");
  expect(raw).not.toContain("longitude");
});

test("a failed import's error log is stored but never in an answer", async () => {
  const created = await upload(adminHeaders(), {
    file: { name: "putten.geojson", content: file([{ id: "E-1", x: 5.1, y: 52.1 }]) },
    srid: "4326",
  });
  const { id } = created.json() as { id: string };
  const outcome = await failDrainImport(ctx.t.db, id, {
    queueMail: async () => {},
    errorLog: '{"msg":"Overpass did not give streets","host":"overpass.test","status":503}\n',
  });
  expect(outcome).toBe("failed");
  expect(await getDrainImportErrorLog(ctx.t.db, id)).toContain("overpass.test");

  const raw = (await get(`/drain-imports/${id}`, adminHeaders())).body;
  expect(JSON.parse(raw).status).toBe("failed");
  expect(raw).not.toMatch(/error_?log/i);
  expect(raw).not.toContain("overpass.test");

  // Discarding clears it, like retrying and expiring do.
  expect((await post(`/drain-imports/${id}/discard`, adminHeaders())).statusCode).toBe(200);
  expect(await getDrainImportErrorLog(ctx.t.db, id)).toBeNull();
});

test("an import row says which transect a moved drain left", async () => {
  const { transectId } = await createCastTransects(ctx, cast);
  const name = (await get(`/transects/${transectId}`, adminHeaders())).json().name;
  // T-1 moves 60 m north, about 30 m from the transect's line; T-2 and T-10 stay.
  const id = await readyImport(ctx, cast.organization.id, adminHeaders().cookie, [
    { municipalId: "T-1", longitude: 5.171, latitude: 52.031 + 60 / 111_195 },
    { municipalId: "T-2", longitude: 5.172, latitude: 52.032 },
    { municipalId: "T-10", longitude: 5.173, latitude: 52.033 },
  ]);
  const response = await get(`/drain-imports/${id}/rows?filter=changed`, adminHeaders());
  expect(response.statusCode).toBe(200);
  const { rows } = response.json() as {
    rows: { municipalId: string; noLongerAlong: { transectId: string; name: string }[] }[];
  };
  expect(rows.map((r) => [r.municipalId, r.noLongerAlong])).toEqual([
    ["T-1", [{ transectId, name }]],
  ]);
  const all = (await get(`/drain-imports/${id}/rows?filter=all`, adminHeaders())).json();
  const t2 = all.rows.find((r: { municipalId: string }) => r.municipalId === "T-2");
  expect(t2.noLongerAlong).toEqual([]);
});
