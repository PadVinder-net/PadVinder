import { afterAll, beforeAll, expect, test } from "vitest";
import {
  createOrganization,
  createWorkingGroup,
  updateOrganization,
  updateWorkingGroup,
} from "./admin";
import { listContactLinks } from "./contact";
import { createTestDatabase, type TestDatabase } from "./testing";

let t: TestDatabase | undefined;

beforeAll(async () => {
  t = await createTestDatabase();
});
afterAll(async () => {
  await t?.drop();
});

const system = { kind: "system" } as const;

async function organization(name: string) {
  const slug = name.toLowerCase().replaceAll(/[^a-z]/g, "");
  return (
    await createOrganization(t!.db, { name, adminEmail: `contact-${slug}@example.test` }, system)
  ).id;
}

async function group(organizationId: string, name: string) {
  const slug = name.toLowerCase().replaceAll(/[^a-z]/g, "");
  return (
    await createWorkingGroup(
      t!.db,
      {
        organizationId,
        name,
        city: "Voorbeeldstad",
        coordinatorEmail: `contact-g-${slug}@example.test`,
      },
      system,
    )
  ).id;
}

test("organizations and their active groups by name in Dutch order, links or null", async () => {
  const zuidelijk = await organization("Zuidelijke Padden");
  const eerste = await organization("Écht Eerste");
  const vreemd = await organization("Vreemde Padden");
  await updateOrganization(
    t!.db,
    {
      organizationId: eerste,
      patch: {
        websiteUrl: "https://eerste.example",
        whatsappCommunityUrl: "https://chat.whatsapp.com/EersteCommunity",
      },
    },
    system,
  );
  const zuid = await group(eerste, "zuid");
  const beek = await group(eerste, "Beek");
  const oud = await group(eerste, "Oud");
  const elders = await group(zuidelijk, "Elders");
  const vreemdeGroep = await group(vreemd, "Vreemde Groep");
  await updateWorkingGroup(
    t!.db,
    { workingGroupId: beek, patch: { whatsappGroupUrl: "https://chat.whatsapp.com/Beek" } },
    system,
  );
  await updateWorkingGroup(t!.db, { workingGroupId: oud, patch: { active: false } }, system);

  const links = await listContactLinks(t!.db, {
    organizationIds: [zuidelijk, eerste],
    // A group of an organization not asked for is left out.
    workingGroupIds: [zuid, beek, oud, elders, vreemdeGroep],
  });

  expect(links).toEqual([
    {
      id: eerste,
      name: "Écht Eerste",
      websiteUrl: "https://eerste.example",
      whatsappCommunityUrl: "https://chat.whatsapp.com/EersteCommunity",
      workingGroups: [
        { id: beek, name: "Beek", whatsappGroupUrl: "https://chat.whatsapp.com/Beek" },
        { id: zuid, name: "zuid", whatsappGroupUrl: null },
      ],
    },
    {
      id: zuidelijk,
      name: "Zuidelijke Padden",
      websiteUrl: null,
      whatsappCommunityUrl: null,
      workingGroups: [{ id: elders, name: "Elders", whatsappGroupUrl: null }],
    },
  ]);
});

test("an organization without groups asked for is listed with none", async () => {
  const alleen = await organization("Alleen Bestuur");
  expect(await listContactLinks(t!.db, { organizationIds: [alleen], workingGroupIds: [] })).toEqual(
    [
      {
        id: alleen,
        name: "Alleen Bestuur",
        websiteUrl: null,
        whatsappCommunityUrl: null,
        workingGroups: [],
      },
    ],
  );
});

test("empty input gives an empty list", async () => {
  expect(await listContactLinks(t!.db, { organizationIds: [], workingGroupIds: [] })).toEqual([]);
});
