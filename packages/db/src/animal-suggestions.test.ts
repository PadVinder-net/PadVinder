import { randomUUID } from "node:crypto";
import { officialSpeciesIds, type DrainCheckAnimal } from "@padvinder/contracts";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, expect, test } from "vitest";
import { createOrganization } from "./admin";
import { listAnimalSuggestions } from "./animal-suggestions";
import { importTestDrains } from "./drains-testing";
import { drainCheckAnimals, drainChecks, drains, users } from "./schema";
import { createTestDatabase, type TestDatabase } from "./testing";

let t: TestDatabase | undefined;

beforeAll(async () => {
  t = await createTestDatabase();
});
afterAll(async () => {
  await t?.drop();
});

const { gewonePad, bruineKikker, kamsalamander } = officialSpeciesIds;

test("animal suggestions are by use; other organizations' checks do not count", async () => {
  const organization = await createOrganization(
    t!.db,
    { name: "Suggesties", adminEmail: "suggestions-admin@example.test" },
    { kind: "system" },
  );
  const other = await createOrganization(
    t!.db,
    { name: "Suggesties Andere", adminEmail: "suggestions-other@example.test" },
    { kind: "system" },
  );
  for (const [org, municipalId, longitude] of [
    [organization, "A-1", 5.17],
    [other, "B-1", 5.18],
  ] as const) {
    await importTestDrains(t!.db, {
      organizationId: org.id,
      createdBy: org.adminUserId,
      drains: [{ municipalId, longitude, latitude: 52.05 }],
    });
  }
  const drainOf = async (organizationId: string) =>
    (
      await t!.db
        .select({ id: drains.id })
        .from(drains)
        .where(eq(drains.organizationId, organizationId))
    )[0]!.id;
  const ownDrain = await drainOf(organization.id);
  const otherDrain = await drainOf(other.id);
  const [user] = await t!.db
    .insert(users)
    .values({ name: "Teller", email: "suggestions-user@example.test" })
    .returning({ id: users.id });

  const checkWith = async (
    animals: DrainCheckAnimal[],
    options: { organizationId?: string; drainId?: string; removed?: boolean } = {},
  ) => {
    const id = randomUUID();
    const now = new Date();
    await t!.db.insert(drainChecks).values({
      id,
      organizationId: options.organizationId ?? organization.id,
      drainId: options.drainId ?? ownDrain,
      userId: user!.id,
      observedAt: now,
      receivedAt: now,
      updatedAt: now,
      outcome: "animals",
      ...(options.removed ? { deletedAt: now, deletedBy: user!.id } : {}),
    });
    await t!.db.insert(drainCheckAnimals).values(
      animals.map((animal) => ({
        drainCheckId: id,
        kind: animal.kind,
        speciesId: animal.kind === "species" ? animal.speciesId : null,
        otherName: animal.kind === "other" ? animal.otherName : null,
        condition: animal.condition,
        count: animal.count,
      })),
    );
  };
  const species = (speciesId: string, condition: "alive" | "dead" = "alive") =>
    ({ kind: "species", speciesId, condition, count: 1 }) as const;
  const otherAnimal = (otherName: string) =>
    ({ kind: "other", otherName, condition: "dead", count: 1 }) as const;
  const unknown = { kind: "unknown", condition: "alive", count: 4 } as const;

  // The pad alive and dead in one check counts as one use.
  await checkWith([species(gewonePad), species(gewonePad, "dead"), otherAnimal("grote muis")]);
  await checkWith([otherAnimal("grote muis"), unknown]);
  await checkWith([otherAnimal("grote muis"), unknown]);
  await checkWith([species(bruineKikker)]);
  await checkWith([species(gewonePad), unknown]);
  await checkWith([otherAnimal("egel")]);
  // Removed, and of another organization: not counted.
  await checkWith([species(kamsalamander)], { removed: true });
  await checkWith([species(kamsalamander), species(kamsalamander, "dead")], { removed: true });
  for (let i = 0; i < 5; i += 1) {
    await checkWith([species(bruineKikker), otherAnimal("vreemde muis")], {
      organizationId: other.id,
      drainId: otherDrain,
    });
  }

  expect(await listAnimalSuggestions(t!.db, organization.id)).toEqual({
    suggestions: [
      { kind: "other", otherName: "grote muis", uses: 3 },
      { kind: "species", speciesId: gewonePad, uses: 2 },
      // Equal uses: species by ID, then other names by name.
      { kind: "species", speciesId: bruineKikker, uses: 1 },
      { kind: "other", otherName: "egel", uses: 1 },
    ],
  });
});
