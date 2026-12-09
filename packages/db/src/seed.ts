import { and, eq, isNull } from "drizzle-orm";
import {
  createOrganization,
  createWorkingGroup,
  findOrCreateAccount,
  grantCoordinator,
  grantOrganizationAdmin,
  grantPlatformAdmin,
  listOrganizations,
  updateOrganization,
  updateWorkingGroup,
} from "./admin";
import type { AuditActor } from "./audit-log";
import type { Db } from "./client";
import { createMembershipRequest } from "./membership-requests";
import { seedDrainChecks } from "./seed-drain-checks";
import { seedDrains } from "./seed-drains";
import { seedTransects } from "./seed-transects";
import { organizations, users, workingGroupMemberships, workingGroups } from "./schema";
import { officialSpeciesIds, updateSpecies } from "./species";
import { updateUserProfile } from "./users";

const system: AuditActor = { kind: "system" };

/**
 * The ID of the applicant's pending request: a fixed, made-up UUIDv7, so a second run finds the
 * request instead of making another one.
 */
export const SEED_MEMBERSHIP_REQUEST_ID = "01a2027b-d680-7000-8000-000000000001";

export function assertLocalSeed(publicOrigin: string | undefined): void {
  if (publicOrigin?.startsWith("https://")) {
    throw new Error("The seed is for local development only.");
  }
}

/**
 * The organization with its admin, contact address and links. One that exists already (seeded
 * before every organization had an admin) gets them too; a second run changes nothing.
 */
async function ensureOrganization(
  db: Db,
  input: {
    name: string;
    adminEmail: string;
    adminName: string;
    contactEmail: string | null;
    websiteUrl: string | null;
    whatsappCommunityUrl: string | null;
  },
): Promise<string> {
  const existing = (await listOrganizations(db)).find((org) => org.name === input.name);
  const organizationId =
    existing?.id ??
    (
      await createOrganization(
        db,
        { name: input.name, adminEmail: input.adminEmail, contactEmail: input.contactEmail },
        system,
      )
    ).id;
  const admin = await grantOrganizationAdmin(
    db,
    { email: input.adminEmail, organizationId },
    system,
  );
  await setName(db, admin.userId, input.adminName);
  // Fills in a missing contact address or link; one a developer changed locally stays.
  const [stored] = await db
    .select({
      contactEmail: organizations.contactEmail,
      websiteUrl: organizations.websiteUrl,
      whatsappCommunityUrl: organizations.whatsappCommunityUrl,
    })
    .from(organizations)
    .where(eq(organizations.id, organizationId));
  const patch = Object.fromEntries(
    (["contactEmail", "websiteUrl", "whatsappCommunityUrl"] as const)
      .filter((key) => input[key] !== null && stored?.[key] === null)
      .map((key) => [key, input[key]]),
  );
  if (Object.keys(patch).length > 0) {
    await updateOrganization(db, { organizationId, patch }, system);
  }
  return organizationId;
}

/**
 * The working group with its coordinator and WhatsApp link. One that exists already (seeded before
 * every working group had a coordinator) gets the coordinator too; a second run changes nothing.
 * A link a developer changed locally stays. A group a developer switched off locally is left as
 * it is: it may be without a coordinator. Without a
 * `coordinatorName` the coordinator stays as the tool makes them: no name, never logged in.
 */
async function ensureWorkingGroup(
  db: Db,
  organizationId: string,
  input: {
    name: string;
    city: string;
    coordinatorEmail: string;
    coordinatorName: string | null;
    whatsappGroupUrl: string | null;
  },
): Promise<string> {
  const organization = (await listOrganizations(db)).find((org) => org.id === organizationId);
  const existing = organization?.workingGroups.find((group) => group.name === input.name);
  let id: string;
  let coordinatorId: string | undefined;
  if (!existing) {
    const created = await createWorkingGroup(
      db,
      {
        organizationId,
        name: input.name,
        city: input.city,
        coordinatorEmail: input.coordinatorEmail,
      },
      system,
    );
    id = created.id;
    coordinatorId = created.coordinatorUserId;
  } else {
    id = existing.id;
    if (existing.active) {
      const granted = await grantCoordinator(
        db,
        { email: input.coordinatorEmail, workingGroupId: id },
        system,
      );
      coordinatorId = granted.userId;
    }
  }
  if (coordinatorId !== undefined && input.coordinatorName !== null) {
    await setName(db, coordinatorId, input.coordinatorName);
  }
  if (input.whatsappGroupUrl !== null) {
    const [stored] = await db
      .select({ whatsappGroupUrl: workingGroups.whatsappGroupUrl })
      .from(workingGroups)
      .where(eq(workingGroups.id, id));
    if (stored?.whatsappGroupUrl === null) {
      await updateWorkingGroup(
        db,
        { workingGroupId: id, patch: { whatsappGroupUrl: input.whatsappGroupUrl } },
        system,
      );
    }
  }
  return id;
}

/**
 * Sets the name only when it differs, so a second run changes nothing. A person with a name has
 * logged in, so local lists look like real use: `last_login_at` is set when it is empty.
 */
async function setName(db: Db, userId: string, name: string): Promise<void> {
  const [row] = await db.select({ name: users.name }).from(users).where(eq(users.id, userId));
  if (row?.name !== name) await updateUserProfile(db, userId, { name });
  await db
    .update(users)
    .set({ lastLoginAt: new Date() })
    .where(and(eq(users.id, userId), isNull(users.lastLoginAt)));
}

async function ensureAccount(db: Db, email: string, name: string): Promise<string> {
  const { id } = await findOrCreateAccount(db, email);
  await setName(db, id, name);
  return id;
}

async function ensureVolunteer(
  db: Db,
  email: string,
  name: string,
  workingGroupId: string,
): Promise<void> {
  const userId = await ensureAccount(db, email, name);
  await db.insert(workingGroupMemberships).values({ userId, workingGroupId }).onConflictDoNothing();
}

/**
 * The rare salamanders get no tile on the Dieren screen (the maintainer's choice, 6 December
 * 2026); they are picked through "Ander dier". A second run changes nothing.
 */
async function seedSpeciesTiles(db: Db): Promise<void> {
  for (const id of [officialSpeciesIds.kamsalamander, officialSpeciesIds.kleineWatersalamander]) {
    await updateSpecies(db, { id, patch: { defaultTile: false } }, system);
  }
}

/** Made-up organizations, groups and people for local development. Idempotent. */
export async function seed(db: Db): Promise<void> {
  await seedSpeciesTiles(db);
  const voorbeeldstad = await ensureOrganization(db, {
    name: "Paddentrek Voorbeeldstad",
    adminEmail: "beheerder@example.test",
    adminName: "Bram Beheer",
    contactEmail: "contact-voorbeeldstad@example.test",
    websiteUrl: "https://paddentrek-voorbeeldstad.example",
    whatsappCommunityUrl: "https://chat.whatsapp.com/VoorbeeldCommunity",
  });
  const fictiefdorp = await ensureOrganization(db, {
    name: "Paddenwerkgroep Fictiefdorp",
    adminEmail: "beheerder-fictiefdorp@example.test",
    adminName: "Fenna Fictief",
    contactEmail: null,
    websiteUrl: null,
    whatsappCommunityUrl: null,
  });
  const noord = await ensureWorkingGroup(db, voorbeeldstad, {
    name: "Noord",
    city: "Voorbeeldstad",
    coordinatorEmail: "coordinator@example.test",
    coordinatorName: "Carla Coördinator",
    whatsappGroupUrl: "https://chat.whatsapp.com/VoorbeeldNoord",
  });
  const zuid = await ensureWorkingGroup(db, voorbeeldstad, {
    name: "Zuid",
    city: "Voorbeeldstad",
    coordinatorEmail: "coordinator-zuid@example.test",
    coordinatorName: "Zoë Zuid",
    whatsappGroupUrl: null,
  });
  // The example of a coordinator who never logged in: no name, no last_login_at.
  const dorp = await ensureWorkingGroup(db, fictiefdorp, {
    name: "Dorp",
    city: "Fictiefdorp",
    coordinatorEmail: "coordinator-dorp@example.test",
    coordinatorName: null,
    whatsappGroupUrl: null,
  });

  const bram = await ensureAccount(db, "beheerder@example.test", "Bram Beheer");
  await seedDrains(db, { organizationId: voorbeeldstad, createdBy: bram });
  await seedTransects(db, { organizationId: voorbeeldstad });

  const admin = await grantPlatformAdmin(db, { email: "hoofdbeheerder@example.test" }, system);
  await setName(db, admin.userId, "Hanna Hoofd");

  await ensureVolunteer(db, "vrijwilliger@example.test", "Vera Vrijwilliger", noord);
  await ensureVolunteer(db, "dubbel@example.test", "Daan Dubbel", zuid);
  await ensureVolunteer(db, "dubbel@example.test", "Daan Dubbel", dorp);
  const applicant = await ensureAccount(db, "aanmelder@example.test", "Noor Nieuw");
  // A second run answers `existing` and changes nothing. A developer who decided, withdrew or
  // deleted it locally keeps it that way; the seed does not undo it.
  const now = new Date();
  await createMembershipRequest(db, {
    id: SEED_MEMBERSHIP_REQUEST_ID,
    userId: applicant,
    workingGroupId: zuid,
    requestedAt: now,
    now,
  });
  // After seedTransects and the volunteer joining Noord: rounds and checks need the routes and people.
  await seedDrainChecks(db, { organizationId: voorbeeldstad, now });
}
