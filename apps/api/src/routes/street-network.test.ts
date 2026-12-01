import { v7 as uuidv7 } from "uuid";
import { afterAll, beforeAll, expect, test } from "vitest";
import { createCast, expectStatuses, type Cast, type ExpectedStatuses } from "../testing/cast";
import { createCastDrains } from "../testing/drains";
import { createTestApp, type TestApp } from "../testing/login";

let ctx: TestApp;
let cast: Cast;
beforeAll(async () => {
  ctx = await createTestApp();
  cast = await createCast(ctx);
  await createCastDrains(ctx, cast);
});
afterAll(() => ctx.close());

const get = (url: string, headers: Record<string, string>) =>
  ctx.app.inject({ url: `/api${url}`, headers });

const networkReaders: ExpectedStatuses = {
  platformAdmin: 200,
  platformAdminUnconfirmed: "passkey_required",
  organizationAdmin: 200,
  organizationAdminUnconfirmed: "passkey_required",
  coordinator: 200,
  volunteer: 403,
  volunteerOtherGroup: 403,
  coordinatorOtherOrganization: 404,
  organizationAdminOtherOrganization: 404,
  applicant: 404,
  anonymous: 401,
};

test("who reads the street network", () =>
  expectStatuses(cast, networkReaders, (h) =>
    get(`/street-network?organizationId=${cast.organization.id}`, h),
  ));

test("the street network is a private, cached feature collection", async () => {
  const response = await get(
    `/street-network?organizationId=${cast.organization.id}`,
    cast.members.coordinator.headers,
  );
  expect(response.statusCode).toBe(200);
  expect(response.headers["cache-control"]).toBe("private, max-age=300");
  expect(response.json()).toEqual({ type: "FeatureCollection", features: expect.any(Array) });
});

test("the street network without organizationId is 400", async () => {
  const response = await get(`/street-network`, cast.members.platformAdmin.headers);
  expect(response.statusCode).toBe(400);
  expect(response.json().code).toBe("invalid_request");
});

test("a box chosen by the client is 400", async () => {
  const response = await get(
    `/street-network?organizationId=${cast.organization.id}&west=5&south=52&east=6&north=53`,
    cast.members.platformAdmin.headers,
  );
  expect(response.statusCode).toBe(400);
});

test("an unknown organization is 404, also for a platform admin", async () => {
  const response = await get(
    `/street-network?organizationId=${uuidv7()}`,
    cast.members.platformAdmin.headers,
  );
  expect(response.statusCode).toBe(404);
});
