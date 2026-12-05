import {
  DRAIN_CHECKS_PAGE_SIZE,
  momentCursorSchema,
  seasonBounds,
  splitMomentCursor,
  type DrainCheckListItem,
} from "@padvinder/contracts";
import { and, desc, eq, gte, inArray, isNull, lt, type SQL } from "drizzle-orm";
import { describeCheckPerson, loadCheckPeople, type CheckViewer } from "./check-people";
import type { Db, DbTransaction } from "./client";
import { selectDrainChecks } from "./drain-checks";
import { drainChecks, species } from "./schema";
import { cast, rowBefore, utcMicrosText } from "./sql";

export type DrainCheckListPage = { checks: DrainCheckListItem[]; nextCursor: string | null };

/**
 * One page of the drain's checks of the season, newest first (`observed_at`, then ID, descending),
 * without removed ones. Paging compares (`observed_at`, `id`) as a row with the cursor's pair, as
 * `listAuditLogEntries` does. The maker is named as far as `viewer` may know them
 * (`describeCheckPerson`).
 */
export async function listDrainChecks(
  db: Db | DbTransaction,
  input: {
    drainId: string;
    season: number;
    viewer: CheckViewer;
    /** From `nextCursor` of the previous page; checked with `momentCursorSchema`. */
    cursor?: string;
    /** Checks per page; `DRAIN_CHECKS_PAGE_SIZE` by default. */
    limit?: number;
  },
): Promise<DrainCheckListPage> {
  const limit = input.limit ?? DRAIN_CHECKS_PAGE_SIZE;
  const { start, end } = seasonBounds(input.season);
  const conditions: (SQL | undefined)[] = [
    eq(drainChecks.drainId, input.drainId),
    gte(drainChecks.observedAt, start),
    lt(drainChecks.observedAt, end),
    isNull(drainChecks.deletedAt),
  ];
  if (input.cursor !== undefined) {
    const cursor = splitMomentCursor(momentCursorSchema.parse(input.cursor));
    conditions.push(
      rowBefore(
        [drainChecks.observedAt, drainChecks.id],
        [cast(cursor.moment, "timestamptz"), cast(cursor.id, "uuid")],
      ),
    );
  }
  const found = await db
    .select({ id: drainChecks.id, cursorMoment: utcMicrosText(drainChecks.observedAt) })
    .from(drainChecks)
    .where(and(...conditions))
    .orderBy(desc(drainChecks.observedAt), desc(drainChecks.id))
    .limit(limit + 1);
  const page = found.slice(0, limit);
  const last = page.at(-1);
  const nextCursor = found.length > limit && last ? `${last.cursorMoment}_${last.id}` : null;
  if (page.length === 0) return { checks: [], nextCursor: null };

  const records = await selectDrainChecks(
    db,
    inArray(
      drainChecks.id,
      page.map((row) => row.id),
    ),
  );
  // A check removed between the two reads is left out.
  if (records.length === 0) return { checks: [], nextCursor };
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

  // `selectDrainChecks` sorts oldest first, on the same pair.
  const checks = records.toReversed().map((record) => ({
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
  return { checks, nextCursor };
}
