import { seasonBounds, type DrainCheckListItem } from "@padvinder/contracts";
import { and, eq, gte, inArray, lt } from "drizzle-orm";
import { describeCheckPerson, loadCheckPeople, type CheckViewer } from "./check-people";
import type { Db, DbTransaction } from "./client";
import { selectDrainChecks } from "./drain-checks";
import { drainChecks, species } from "./schema";

/**
 * The drain's checks of the season, newest first (by `observed_at`, then ID), without removed
 * ones. The maker is named as far as `viewer` may know them (`describeCheckPerson`).
 */
export async function listDrainChecks(
  db: Db | DbTransaction,
  input: { drainId: string; season: number; viewer: CheckViewer },
): Promise<DrainCheckListItem[]> {
  const { start, end } = seasonBounds(input.season);
  const records = await selectDrainChecks(
    db,
    and(
      eq(drainChecks.drainId, input.drainId),
      gte(drainChecks.observedAt, start),
      lt(drainChecks.observedAt, end),
    ),
  );
  if (records.length === 0) return [];

  // A drain and its checks belong to one organization.
  const { organizationId } = records[0]!;
  const people = await loadCheckPeople(db, {
    organizationId,
    userIds: records.map((record) => record.userId),
  });
  const speciesIds = [
    ...new Set(
      records.flatMap((record) =>
        record.animals.flatMap((animal) => (animal.kind === "species" ? [animal.speciesId] : [])),
      ),
    ),
  ];
  const speciesRows =
    speciesIds.length === 0
      ? []
      : await db
          .select({ id: species.id, dutchName: species.dutchName })
          .from(species)
          .where(inArray(species.id, speciesIds));
  const speciesNames = new Map(speciesRows.map((row) => [row.id, row.dutchName]));

  // `selectDrainChecks` sorts oldest first.
  return records.toReversed().map((record) => ({
    id: record.id,
    observedAt: record.observedAt.toISOString(),
    person: describeCheckPerson(input.viewer, organizationId, people.get(record.userId)!),
    outcome: record.outcome,
    failureReason: record.failureReason,
    failureText: record.failureText,
    note: record.note,
    changed: record.changed,
    inRound: record.roundId !== null,
    animals: record.animals.map((animal) => ({
      kind: animal.kind,
      speciesId: animal.kind === "species" ? animal.speciesId : null,
      name:
        animal.kind === "species"
          ? speciesNames.get(animal.speciesId)!
          : animal.kind === "other"
            ? animal.otherName
            : "onbekend",
      condition: animal.condition,
      count: animal.count,
    })),
  }));
}
