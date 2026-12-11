import {
  momentCursorSchema,
  splitMomentCursor,
  TRANSECT_ROUNDS_PAGE_SIZE,
  type TransectRoundListItem,
} from "@padvinder/contracts";
import { and, countDistinct, desc, eq, inArray, isNull, type SQL } from "drizzle-orm";
import { describeCheckPerson, loadCheckPeople, type CheckViewer } from "./check-people";
import type { Db, DbTransaction } from "./client";
import { drainChecks, rounds } from "./schema";
import { cast, countWhere, rowBefore, utcMicrosText } from "./sql";

export type TransectRoundListPage = { rounds: TransectRoundListItem[]; nextCursor: string | null };

/**
 * One page of the transect's rounds, newest first (`started_at`, then ID, descending), running ones
 * included. Paging compares (`started_at`, `id`) as a row with the cursor's pair, as
 * `listDrainChecks` does. The walker is named as far as `viewer` may know them
 * (`describeCheckPerson`).
 */
export async function listTransectRounds(
  db: Db | DbTransaction,
  input: {
    transectId: string;
    viewer: CheckViewer;
    /** From `nextCursor` of the previous page; checked with `momentCursorSchema`. */
    cursor?: string;
    /** Rounds per page; `TRANSECT_ROUNDS_PAGE_SIZE` by default. */
    limit?: number;
  },
): Promise<TransectRoundListPage> {
  const limit = input.limit ?? TRANSECT_ROUNDS_PAGE_SIZE;
  const conditions: (SQL | undefined)[] = [eq(rounds.transectId, input.transectId)];
  if (input.cursor !== undefined) {
    const cursor = splitMomentCursor(momentCursorSchema.parse(input.cursor));
    conditions.push(
      rowBefore(
        [rounds.startedAt, rounds.id],
        [cast(cursor.moment, "timestamptz"), cast(cursor.id, "uuid")],
      ),
    );
  }
  const found = await db
    .select({
      id: rounds.id,
      organizationId: rounds.organizationId,
      userId: rounds.userId,
      startedAt: rounds.startedAt,
      endedAt: rounds.endedAt,
      endedBy: rounds.endedBy,
      cursorMoment: utcMicrosText(rounds.startedAt),
    })
    .from(rounds)
    .where(and(...conditions))
    .orderBy(desc(rounds.startedAt), desc(rounds.id))
    .limit(limit + 1);
  const page = found.slice(0, limit);
  const last = page.at(-1);
  const nextCursor = found.length > limit && last ? `${last.cursorMoment}_${last.id}` : null;
  if (page.length === 0) return { rounds: [], nextCursor: null };

  const counts = await db
    .select({
      roundId: drainChecks.roundId,
      drainCount: countDistinct(drainChecks.drainId),
      failedCount: countWhere(eq(drainChecks.outcome, "failed")),
    })
    .from(drainChecks)
    .where(
      and(
        inArray(
          drainChecks.roundId,
          page.map((round) => round.id),
        ),
        isNull(drainChecks.deletedAt),
      ),
    )
    .groupBy(drainChecks.roundId);
  const countsOf = new Map(counts.map((row) => [row.roundId, row]));

  // A transect and its rounds belong to one organization.
  const { organizationId } = page[0]!;
  const people = await loadCheckPeople(db, {
    organizationId,
    userIds: page.map((round) => round.userId),
  });
  return {
    rounds: page.map((round) => {
      const person = people.get(round.userId);
      return {
        id: round.id,
        startedAt: round.startedAt.toISOString(),
        endedAt: round.endedAt?.toISOString() ?? null,
        endedBy: round.endedBy as TransectRoundListItem["endedBy"],
        person: person
          ? describeCheckPerson(input.viewer, organizationId, person)
          : { kind: "formerMember" },
        drainCount: countsOf.get(round.id)?.drainCount ?? 0,
        failedCount: countsOf.get(round.id)?.failedCount ?? 0,
      };
    }),
    nextCursor,
  };
}
