import type { AnimalSuggestions } from "@padvinder/contracts";
import { sql } from "drizzle-orm";
import type { Db, DbTransaction } from "./client";
import { drainCheckAnimals, drainChecks } from "./schema";

/**
 * The species and other names used in the organization's checks (removed checks left out), by
 * the number of checks that name them, most first, then by species ID or name. `unknown` is not
 * listed: the app puts "Onbekend" first itself.
 */
export async function listAnimalSuggestions(
  db: Db | DbTransaction,
  organizationId: string,
): Promise<AnimalSuggestions> {
  const result = await db.execute<{
    kind: "species" | "other";
    species_id: string | null;
    other_name: string | null;
    uses: number;
  }>(sql`
    select a.kind, a.species_id, a.other_name, count(distinct c.id)::int as uses
    from ${drainCheckAnimals} a
    join ${drainChecks} c on c.id = a.drain_check_id
    where c.organization_id = ${organizationId}
      and c.deleted_at is null
      and a.kind in ('species', 'other')
    group by a.kind, a.species_id, a.other_name
    order by uses desc, coalesce(a.species_id::text, a.other_name) collate "C"
  `);
  return {
    suggestions: result.rows.map((row) =>
      row.kind === "species"
        ? { kind: "species" as const, speciesId: row.species_id!, uses: Number(row.uses) }
        : { kind: "other" as const, otherName: row.other_name!, uses: Number(row.uses) },
    ),
  };
}
