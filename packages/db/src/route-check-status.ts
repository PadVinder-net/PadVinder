import {
  routeStatusFor,
  seasonOf,
  type RouteCheckStatus,
  type RunningRoundOnRoute,
} from "@padvinder/contracts";
import { and, asc, inArray, isNull } from "drizzle-orm";
import { describeCheckPerson, loadCheckPeople, type CheckViewer } from "./check-people";
import { drainCheckStats, type DrainCheckStats } from "./check-status";
import type { Db, DbTransaction } from "./client";
import { rounds, transectDrains } from "./schema";

/**
 * The rounds on these transects that have not ended, by transect ID, oldest first, each walker as
 * `viewer` may know them (`describeCheckPerson`). A transect without one is not in the map.
 */
export async function runningRoundsOn(
  db: Db | DbTransaction,
  input: { transectIds: string[]; viewer: CheckViewer },
): Promise<Map<string, RunningRoundOnRoute[]>> {
  const { transectIds, viewer } = input;
  const running = new Map<string, RunningRoundOnRoute[]>();
  if (transectIds.length === 0) return running;
  const rows = await db
    .select({
      id: rounds.id,
      organizationId: rounds.organizationId,
      transectId: rounds.transectId,
      userId: rounds.userId,
      startedAt: rounds.startedAt,
    })
    .from(rounds)
    .where(and(isNull(rounds.endedAt), inArray(rounds.transectId, transectIds)))
    .orderBy(asc(rounds.startedAt), asc(rounds.id));
  for (const organizationId of new Set(rows.map((r) => r.organizationId))) {
    const ofOrganization = rows.filter((r) => r.organizationId === organizationId);
    const people = await loadCheckPeople(db, {
      organizationId,
      userIds: ofOrganization.map((r) => r.userId),
    });
    for (const round of ofOrganization) {
      const person = people.get(round.userId);
      const list = running.get(round.transectId) ?? [];
      list.push({
        id: round.id,
        startedAt: round.startedAt.toISOString(),
        isOwn: round.userId === viewer.userId,
        person: person
          ? describeCheckPerson(viewer, organizationId, person)
          : { kind: "formerMember" },
      });
      running.set(round.transectId, list);
    }
  }
  return running;
}

/** A route's status at `now`, from the newest attempt of each of its drains (`routeStatusFor`). */
export function toRouteCheckStatus(input: {
  drainIds: readonly string[];
  stats: Map<string, DrainCheckStats>;
  hasRunningRound: boolean;
  now: Date;
}): RouteCheckStatus {
  const { drainIds, stats, hasRunningRound, now } = input;
  const status = routeStatusFor({
    drainLastAttemptAt: drainIds.map(
      (drainId) => stats.get(drainId)?.lastAttempt?.observedAt ?? null,
    ),
    hasRunningRound,
    now,
  });
  return {
    status: status.status,
    decidingAttemptAt: status.decidingAttemptAt?.toISOString() ?? null,
  };
}

export type RouteCheckInfo = {
  checkStatus: RouteCheckStatus;
  runningRounds: RunningRoundOnRoute[];
};

/**
 * The status and running rounds of these transects of one organization at `now`, by transect ID;
 * every given ID is in the map. Status from the drains on each transect.
 */
export async function routeCheckInfo(
  db: Db,
  input: { organizationId: string; transectIds: string[]; viewer: CheckViewer; now: Date },
): Promise<Map<string, RouteCheckInfo>> {
  const { organizationId, transectIds, viewer, now } = input;
  if (transectIds.length === 0) return new Map();
  const [drainRows, stats, running] = await Promise.all([
    db
      .select({ transectId: transectDrains.transectId, drainId: transectDrains.drainId })
      .from(transectDrains)
      .where(inArray(transectDrains.transectId, transectIds)),
    drainCheckStats(db, { organizationIds: [organizationId], season: seasonOf(now) }),
    runningRoundsOn(db, { transectIds, viewer }),
  ]);
  const drainsOf = new Map<string, string[]>();
  for (const { transectId, drainId } of drainRows) {
    drainsOf.set(transectId, [...(drainsOf.get(transectId) ?? []), drainId]);
  }
  return new Map(
    transectIds.map((transectId) => {
      const runningRounds = running.get(transectId) ?? [];
      const checkStatus = toRouteCheckStatus({
        drainIds: drainsOf.get(transectId) ?? [],
        stats,
        hasRunningRound: runningRounds.length > 0,
        now,
      });
      return [transectId, { checkStatus, runningRounds }];
    }),
  );
}
