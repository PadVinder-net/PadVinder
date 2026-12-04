import {
  CHECK_CHANGE_WINDOW_MS,
  routeStatusFor,
  seasonOf,
  type AppMap,
  type AppMapDrainTransect,
  type AppMapTransect,
  type DrainCheck,
  type RunningRoundOnRoute,
} from "@padvinder/contracts";
import { and, asc, eq, gt, inArray, isNull, or } from "drizzle-orm";
import type { Access } from "./access";
import { describeCheckPerson, loadCheckPeople, type CheckViewer } from "./check-people";
import { drainCheckStats, toDrainCheckStatus } from "./check-status";
import type { Db } from "./client";
import { selectDrainChecks, toDrainCheck } from "./drain-checks";
import {
  drainChecks,
  drains,
  organizations,
  rounds,
  transectDrains,
  transects,
  workingGroups,
} from "./schema";
import { dutchOrder, naturalOrder } from "./sql";

export type AppMapAccess = Pick<Access, "memberships" | "adminOfOrganizationIds">;

/** The organizations of the memberships and the admin rows, each once. A platform admin's flag adds none. */
export function appMapOrganizationIds(access: AppMapAccess): string[] {
  return [
    ...new Set([
      ...access.memberships.map((m) => m.organizationId),
      ...access.adminOfOrganizationIds,
    ]),
  ];
}

/**
 * What the app's map shows: per organization the person belongs to, every drain and the active
 * transects of active working groups they may see. "Shown": the transect's organization is one
 * the person administers, or its working group is one of their memberships. A drain also names
 * the active transects it is on that are not shown (`shown: false`), without their lines.
 *
 * Each drain carries its check status at `now` and the person's own checks of it that may still
 * change (arrived less than `CHECK_CHANGE_WINDOW_MS` ago, not removed). Each shown transect carries
 * its status, from the newest attempt of each of its drains, and its running rounds, oldest first,
 * with the person as `viewer` may know them (`describeCheckPerson`).
 */
export async function getAppMap(
  db: Db,
  input: {
    access: AppMapAccess;
    organizationIds: readonly string[];
    userId: string;
    viewer: CheckViewer;
    now: Date;
  },
): Promise<AppMap> {
  const { access, organizationIds, userId, viewer, now } = input;
  if (organizationIds.length === 0) return { organizations: [] };
  const ids = [...organizationIds];
  // One rule for "shown", used for a drain's routes and for the routes with their lines.
  const shownConditions = [
    inArray(transects.organizationId, access.adminOfOrganizationIds),
    inArray(
      transects.workingGroupId,
      access.memberships.map((m) => m.workingGroupId),
    ),
  ];
  const shown = or(...shownConditions)!;
  const visibleTransect = and(transects.active, workingGroups.active);

  const changeableSince = new Date(now.getTime() - CHECK_CHANGE_WINDOW_MS);

  // One snapshot: a transect saved between the reads must not leave a shown route out of
  // `transects`, and a check or round must match the statuses it is shown with.
  const read = await db.transaction(
    async (tx) => {
      const rows = [
        await tx
          .select({ id: organizations.id, name: organizations.name })
          .from(organizations)
          .where(inArray(organizations.id, ids))
          .orderBy(dutchOrder(organizations.name), organizations.id),
        await tx
          .select({
            organizationId: drains.organizationId,
            id: drains.id,
            municipalId: drains.municipalId,
            type: drains.type,
            street: drains.street,
            houseNumber: drains.houseNumber,
            location: drains.location,
          })
          .from(drains)
          .where(inArray(drains.organizationId, ids))
          .orderBy(naturalOrder(drains.municipalId), drains.id),
        await tx
          .select({
            drainId: transectDrains.drainId,
            id: transects.id,
            name: transects.name,
            color: transects.color,
            workingGroupName: workingGroups.name,
            shown: or(...shownConditions)!.mapWith(Boolean),
          })
          .from(transectDrains)
          .innerJoin(transects, eq(transects.id, transectDrains.transectId))
          .innerJoin(workingGroups, eq(workingGroups.id, transects.workingGroupId))
          .innerJoin(
            drains,
            and(
              eq(drains.id, transectDrains.drainId),
              eq(drains.organizationId, transects.organizationId),
            ),
          )
          .where(and(inArray(transects.organizationId, ids), visibleTransect))
          .orderBy(dutchOrder(transects.name), transects.id),
        await tx
          .select({
            organizationId: transects.organizationId,
            id: transects.id,
            name: transects.name,
            kind: transects.kind,
            color: transects.color,
            workingGroupId: transects.workingGroupId,
            workingGroupName: workingGroups.name,
            lengthM: transects.lengthM,
            line: transects.line,
          })
          .from(transects)
          .innerJoin(workingGroups, eq(workingGroups.id, transects.workingGroupId))
          .where(and(inArray(transects.organizationId, ids), visibleTransect, shown))
          .orderBy(dutchOrder(transects.name), transects.id),
      ] as const;
      const transectRows = rows[3];
      const stats = await drainCheckStats(tx, { organizationIds: ids, season: seasonOf(now) });
      const ownChecks = await selectDrainChecks(
        tx,
        and(
          eq(drainChecks.userId, userId),
          inArray(drainChecks.organizationId, ids),
          gt(drainChecks.receivedAt, changeableSince),
        ),
      );
      const shownTransectIds = transectRows.map((t) => t.id);
      const runningRoundRows =
        shownTransectIds.length === 0
          ? []
          : await tx
              .select({
                id: rounds.id,
                organizationId: rounds.organizationId,
                transectId: rounds.transectId,
                userId: rounds.userId,
                startedAt: rounds.startedAt,
              })
              .from(rounds)
              .where(and(isNull(rounds.endedAt), inArray(rounds.transectId, shownTransectIds)))
              .orderBy(asc(rounds.startedAt), asc(rounds.id));
      const runningRounds = new Map<string, RunningRoundOnRoute[]>();
      for (const organizationId of new Set(runningRoundRows.map((r) => r.organizationId))) {
        const ofOrganization = runningRoundRows.filter((r) => r.organizationId === organizationId);
        const people = await loadCheckPeople(tx, {
          organizationId,
          userIds: ofOrganization.map((r) => r.userId),
        });
        for (const round of ofOrganization) {
          const person = people.get(round.userId);
          const list = runningRounds.get(round.transectId) ?? [];
          list.push({
            id: round.id,
            startedAt: round.startedAt.toISOString(),
            isOwn: round.userId === userId,
            person: person
              ? describeCheckPerson(viewer, organizationId, person)
              : { kind: "formerMember" },
          });
          runningRounds.set(round.transectId, list);
        }
      }
      return { rows, stats, ownChecks, runningRounds };
    },
    { isolationLevel: "repeatable read", accessMode: "read only" },
  );
  const [organizationRows, drainRows, drainTransectRows, transectRows] = read.rows;
  const { stats, runningRounds } = read;
  const ownChecksOf = new Map<string, DrainCheck[]>();
  for (const record of read.ownChecks) {
    const list = ownChecksOf.get(record.drainId) ?? [];
    list.push(toDrainCheck(record));
    ownChecksOf.set(record.drainId, list);
  }

  // Rows come ordered by route name, so each drain's list keeps that order.
  const transectsOfDrain = new Map<string, AppMapDrainTransect[]>();
  const drainsOfTransect = new Map<string, string[]>();
  for (const { drainId, ...transect } of drainTransectRows) {
    const list = transectsOfDrain.get(drainId) ?? [];
    list.push(transect);
    transectsOfDrain.set(drainId, list);
    drainsOfTransect.set(transect.id, [...(drainsOfTransect.get(transect.id) ?? []), drainId]);
  }

  return {
    organizations: organizationRows.map((organization) => ({
      id: organization.id,
      name: organization.name,
      drains: drainRows
        .filter((d) => d.organizationId === organization.id)
        .map((d) => ({
          id: d.id,
          municipalId: d.municipalId,
          type: d.type,
          street: d.street,
          houseNumber: d.houseNumber,
          longitude: d.location.x,
          latitude: d.location.y,
          transects: transectsOfDrain.get(d.id) ?? [],
          checkStatus: toDrainCheckStatus(stats.get(d.id), now),
          ownChecks: ownChecksOf.get(d.id) ?? [],
        })),
      transects: transectRows
        .filter((t) => t.organizationId === organization.id)
        .map((t) => {
          const drainIds = drainsOfTransect.get(t.id) ?? [];
          const running = runningRounds.get(t.id) ?? [];
          const status = routeStatusFor({
            drainLastAttemptAt: drainIds.map(
              (drainId) => stats.get(drainId)?.lastAttempt?.observedAt ?? null,
            ),
            hasRunningRound: running.length > 0,
            now,
          });
          return {
            id: t.id,
            name: t.name,
            kind: t.kind as AppMapTransect["kind"],
            color: t.color,
            workingGroup: { id: t.workingGroupId, name: t.workingGroupName },
            drainCount: drainIds.length,
            lengthM: t.lengthM,
            checkStatus: {
              status: status.status,
              decidingAttemptAt: status.decidingAttemptAt?.toISOString() ?? null,
            },
            runningRounds: running,
            line: {
              type: "LineString" as const,
              // The contract's line type is [number, number][], the column's is GeoJSON's Position[].
              coordinates: t.line.coordinates.map(([x, y]) => [x!, y!] as [number, number]),
            },
          };
        }),
    })),
  };
}
