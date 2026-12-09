import type { ContactResponse } from "@padvinder/contracts";
import {
  createOrganization,
  createWorkingGroup,
  grantOrganizationAdmin,
  updateOrganization,
  updateWorkingGroup,
  workingGroupMemberships,
} from "@padvinder/db";
import { afterAll, beforeAll, expect, test } from "vitest";
import { createCast, expectStatuses, type Cast, type CastMember } from "../testing/cast";
import { createTestApp, loginAs, type TestApp } from "../testing/login";

let ctx: TestApp;
let cast: Cast;
const system = { kind: "system" } as const;
const WEBSITE = "https://cast-organisatie.example";
const COMMUNITY = "https://chat.whatsapp.com/CastCommunity";
const GROUP_LINK = "https://chat.whatsapp.com/CastWerkgroep";
const OTHER_GROUP_LINK = "https://chat.whatsapp.com/CastAndereWerkgroep";

beforeAll(async () => {
  ctx = await createTestApp();
  cast = await createCast(ctx);
  await updateOrganization(
    ctx.t.db,
    {
      organizationId: cast.organization.id,
      patch: { websiteUrl: WEBSITE, whatsappCommunityUrl: COMMUNITY },
    },
    system,
  );
  await updateWorkingGroup(
    ctx.t.db,
    { workingGroupId: cast.workingGroup.workingGroupId, patch: { whatsappGroupUrl: GROUP_LINK } },
    system,
  );
  await updateWorkingGroup(
    ctx.t.db,
    {
      workingGroupId: cast.otherGroup.workingGroupId,
      patch: { whatsappGroupUrl: OTHER_GROUP_LINK },
    },
    system,
  );
});
afterAll(() => ctx.close());

const get = (headers: Record<string, string>) => ctx.app.inject({ url: "/api/contact", headers });
const contactOf = async (headers: Record<string, string>) => {
  const res = await get(headers);
  expect(res.statusCode).toBe(200);
  return { body: res.body, contact: res.json() as ContactResponse };
};
const contactOfMember = (member: CastMember) => contactOf(cast.members[member].headers);

test("everyone logged in may ask", () =>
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

test("a volunteer gets their organization and only their own group, raw JSON", async () => {
  const { body, contact } = await contactOfMember("volunteer");
  expect(contact).toEqual({
    organizations: [
      {
        id: cast.organization.id,
        name: "Cast Organisatie",
        websiteUrl: WEBSITE,
        whatsappCommunityUrl: COMMUNITY,
        workingGroups: [
          {
            id: cast.workingGroup.workingGroupId,
            name: "Cast Werkgroep",
            whatsappGroupUrl: GROUP_LINK,
          },
        ],
      },
    ],
  });
  for (const absent of [
    OTHER_GROUP_LINK,
    cast.otherGroup.workingGroupId,
    "Cast Andere",
    "@",
    "email",
    "phone",
  ]) {
    expect(body).not.toContain(absent);
  }
});

test("an applicant and a platform admin without a role get an empty list", async () => {
  for (const member of ["applicant", "platformAdmin", "platformAdminUnconfirmed"] as const) {
    expect((await contactOfMember(member)).contact, member).toEqual({ organizations: [] });
  }
});

test("an admin without a membership gets the organization without groups", async () => {
  const { contact } = await contactOfMember("organizationAdmin");
  expect(contact.organizations.map((o) => [o.id, o.websiteUrl, o.workingGroups])).toEqual([
    [cast.organization.id, WEBSITE, []],
  ]);
});

test("an unconfirmed admin who is a volunteer gets the organization and their group, no passkey_required", async () => {
  const res = await get(cast.members.organizationAdminUnconfirmed.headers);
  expect(res.statusCode).toBe(200);
  expect(res.body).not.toContain("passkey_required");
  const contact = res.json() as ContactResponse;
  expect(contact.organizations.map((o) => o.id)).toEqual([cast.organization.id]);
  expect(contact.organizations[0]!.workingGroups.map((g) => g.id)).toEqual([
    cast.workingGroup.workingGroupId,
  ]);
});

test("a volunteer of one organization who administers another gets both, sorted by name", async () => {
  const email = "contact-both@example.test";
  const both = await loginAs(ctx, email);
  await ctx.t.db.insert(workingGroupMemberships).values({
    userId: both.userId,
    workingGroupId: cast.foreignGroup.workingGroupId,
    isCoordinator: false,
  });
  await grantOrganizationAdmin(ctx.t.db, { email, organizationId: cast.organization.id }, system);
  const { contact } = await contactOf(both.headers);
  expect(contact.organizations.map((o) => [o.name, o.workingGroups.map((g) => g.name)])).toEqual([
    ["Cast Andere", ["Cast Vreemde werkgroep"]],
    ["Cast Organisatie", []],
  ]);
});

test("a switched-off group is left out", async () => {
  const email = "contact-off-coordinator@example.test";
  const coordinator = await loginAs(ctx, email);
  const { id: organizationId } = await createOrganization(
    ctx.t.db,
    { name: "Contact Uit", adminEmail: "contact-off-admin@example.test" },
    system,
  );
  const group = async (name: string) =>
    (
      await createWorkingGroup(
        ctx.t.db,
        { organizationId, name, city: "Enschede", coordinatorEmail: email },
        system,
      )
    ).id;
  const aan = await group("Aan");
  const uit = await group("Uit");
  // Its coordinator stays a member of the switched-off group.
  await updateWorkingGroup(ctx.t.db, { workingGroupId: uit, patch: { active: false } }, system);
  const { contact } = await contactOf(coordinator.headers);
  expect(contact.organizations.map((o) => [o.id, o.workingGroups.map((g) => g.id)])).toEqual([
    [organizationId, [aan]],
  ]);
});

test("a group without a link is listed with whatsappGroupUrl null", async () => {
  const { contact } = await contactOfMember("coordinatorOtherOrganization");
  expect(contact.organizations).toEqual([
    {
      id: cast.otherOrganization.id,
      name: "Cast Andere",
      websiteUrl: null,
      whatsappCommunityUrl: null,
      workingGroups: [
        {
          id: cast.foreignGroup.workingGroupId,
          name: "Cast Vreemde werkgroep",
          whatsappGroupUrl: null,
        },
      ],
    },
  ]);
});
