import type { AnimalSuggestions } from "@padvinder/contracts";
import { and, asc, countDistinct, desc, eq, inArray, isNull } from "drizzle-orm";
import type { Db, DbTransaction } from "./client";
import { drainCheckAnimals, drainChecks } from "./schema";

/**
 * The species and other names used in the organization's checks (removed checks left out), by
 * the number of checks that name them, most first, then species by ID, then other names by name. `unknown` is not
 * listed: the app puts "Onbekend" first itself.
 */
export async function listAnimalSuggestions(
  db: Db | DbTransaction,
  organizationId: string,
): Promise<AnimalSuggestions> {
  const uses = countDistinct(drainChecks.id);
  const rows = await db
    .select({
      kind: drainCheckAnimals.kind,
      speciesId: drainCheckAnimals.speciesId,
      otherName: drainCheckAnimals.otherName,
      uses,
    })
    .from(drainCheckAnimals)
    .innerJoin(drainChecks, eq(drainChecks.id, drainCheckAnimals.drainCheckId))
    .where(
      and(
        eq(drainChecks.organizationId, organizationId),
        isNull(drainChecks.deletedAt),
        inArray(drainCheckAnimals.kind, ["species", "other"]),
      ),
    )
    .groupBy(drainCheckAnimals.kind, drainCheckAnimals.speciesId, drainCheckAnimals.otherName)
    .orderBy(desc(uses), asc(drainCheckAnimals.speciesId), asc(drainCheckAnimals.otherName));
  return {
    suggestions: rows.map((row) =>
      row.kind === "species"
        ? { kind: "species" as const, speciesId: row.speciesId!, uses: row.uses }
        : { kind: "other" as const, otherName: row.otherName!, uses: row.uses },
    ),
  };
}
