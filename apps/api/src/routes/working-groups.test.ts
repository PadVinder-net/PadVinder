import { auditLogEntries } from "@padvinder/db";
import { and, eq } from "drizzle-orm";
import { afterAll, beforeAll, expect, test } from "vitest";
import {
  createCast,
  expectStatuses,
  OTHER_GROUP_COORDINATOR_EMAIL,
  type Cast,
  type CastLogin,
} from "../testing/cast";
import { createTestApp, loginAs, type TestApp } from "../testing/login";

let ctx: TestApp;
let cast: Cast;
beforeAll(async () => {
  ctx = await createTestApp();
  cast = await createCast(ctx);
});
afterAll(() => ctx.close());

const get = (member: CastLogin) =>
  ctx.app.inject({ url: "/api/working-groups", headers: member.headers });

test("everyone logged in gets the list, nobody else", async () =>
  await expectStatuses(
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
    (headers) => ctx.app.inject({ url: "/api/working-groups", headers }),
  ));

test("a row holds exactly id, name, city and the organization's id and name", async () => {
  const [row] = (await get(cast.members.applicant)).json().workingGroups;
  expect(Object.keys(row).sort()).toEqual(["city", "id", "name", "organization"]);
  expect(Object.keys(row.organization).sort()).toEqual(["id", "name"]);
});

test("the list includes groups of other organizations", async () => {
  const ids = (await get(cast.members.volunteer))
    .json()
    .workingGroups.map((g: { id: string }) => g.id);
  expect(ids).toContain(cast.workingGroup.workingGroupId);
  expect(ids).toContain(cast.foreignGroup.workingGroupId);
});

const patch = (headers: Record<string, string>, workingGroupId: string, payload: object) =>
  ctx.app.inject({
    method: "PATCH",
    url: `/api/working-groups/${workingGroupId}`,
    headers,
    payload,
  });
const link = "https://chat.whatsapp.com/VoorbeeldCast";

async function updatedEntries(workingGroupId: string) {
  return ctx.t.db
    .select({ details: auditLogEntries.details })
    .from(auditLogEntries)
    .where(
      and(
        eq(auditLogEntries.action, "working_group.updated"),
        eq(auditLogEntries.subjectId, workingGroupId),
      ),
    );
}

test("who may set the group's WhatsApp link", async () =>
  await expectStatuses(
    cast,
    {
      platformAdmin: 200,
      platformAdminUnconfirmed: "passkey_required",
      organizationAdmin: 200,
      organizationAdminUnconfirmed: "passkey_required",
      coordinator: 403,
      volunteer: 403,
      volunteerOtherGroup: 404,
      coordinatorOtherOrganization: 404,
      organizationAdminOtherOrganization: 404,
      applicant: 404,
      anonymous: 401,
    },
    (headers) => patch(headers, cast.workingGroup.workingGroupId, { whatsappGroupUrl: link }),
  ));

test("a coordinator of another group of the organization gets 404", async () => {
  const other = await loginAs(ctx, OTHER_GROUP_COORDINATOR_EMAIL);
  const res = await patch(other.headers, cast.workingGroup.workingGroupId, {
    whatsappGroupUrl: link,
  });
  expect(res.statusCode).toBe(404);
});

test("sets and empties the link; managed-working-groups carries it", async () => {
  const id = cast.otherGroup.workingGroupId;
  const admin = cast.members.organizationAdmin.headers;
  const set = await patch(admin, id, { whatsappGroupUrl: ` ${link} ` });
  expect(set.statusCode).toBe(200);
  expect(set.json().whatsappGroupUrl).toBe(link);
  const listed = (await ctx.app.inject({ url: "/api/managed-working-groups", headers: admin }))
    .json()
    .workingGroups.find((g: { id: string }) => g.id === id);
  expect(listed.whatsappGroupUrl).toBe(link);

  const emptied = await patch(admin, id, { whatsappGroupUrl: null });
  expect(emptied.statusCode).toBe(200);
  expect(emptied.json().whatsappGroupUrl).toBeNull();
});

test("an invalid link is 400 with an issue on whatsappGroupUrl", async () => {
  const res = await patch(cast.members.organizationAdmin.headers, cast.otherGroup.workingGroupId, {
    whatsappGroupUrl: "https://wa.me/31600000000",
  });
  expect(res.statusCode).toBe(400);
  expect(res.json()).toMatchObject({
    code: "invalid_request",
    issues: [{ path: "whatsappGroupUrl" }],
  });
  expect(res.body).not.toContain("wa.me");
});

test("working_group.updated says whatsappGroupChanged, never the link; the same link writes no entry", async () => {
  const id = cast.otherGroup.workingGroupId;
  const admin = cast.members.organizationAdmin.headers;
  await patch(admin, id, { whatsappGroupUrl: null });
  const before = await updatedEntries(id);
  await patch(admin, id, { whatsappGroupUrl: link });
  const after = await updatedEntries(id);
  expect(after.slice(before.length).map((entry) => entry.details)).toEqual([
    { whatsappGroupChanged: true },
  ]);
  expect(JSON.stringify(after)).not.toContain("chat.whatsapp.com");
  const again = await patch(admin, id, { whatsappGroupUrl: `  ${link}\n` });
  expect(again.statusCode).toBe(200);
  expect(await updatedEntries(id)).toEqual(after);
});

test("the public directory never holds the link", async () => {
  const res = await patch(cast.members.platformAdmin.headers, cast.workingGroup.workingGroupId, {
    whatsappGroupUrl: link,
  });
  expect(res.statusCode).toBe(200);
  expect((await get(cast.members.applicant)).body.toLowerCase()).not.toContain("whatsapp");
});
