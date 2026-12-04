import {
  ALONG_TRANSECT_M,
  TRANSECT_COLORS,
  TRANSECTS_PAGE_SIZE,
  type LineString,
  type MultiPoint,
  type Transect,
  type TransectDrain,
  type TransectKind,
  type TransectMapItem,
  type TransectRoute,
  type TransectSummary,
} from "@padvinder/contracts";
import { and, asc, count, eq, ilike, inArray, type SQL } from "drizzle-orm";
import { QueryBuilder } from "drizzle-orm/pg-core";
import { normalizeName } from "./admin";
import { isUniqueViolation } from "./unique-violation";
import { recordAudit, type AuditActor, type AuditDetails } from "./audit-log";
import type { CheckViewer } from "./check-people";
import type { Db, DbTransaction } from "./client";
import { lockOrganizationDrains } from "./drains-lock";
import { notifyTransectsChanged } from "./notifications";
import { encodeOrderCursor, escapeLike, requireOrderCursor } from "./order-cursor";
import { routeCheckInfo, type RouteCheckInfo } from "./route-check-status";
import { drains, transectDrains, transects, workingGroups } from "./schema";
import {
  advisoryXactLock,
  cast,
  dutchOrder,
  latitudeOf,
  longitudeOf,
  now,
  rowAfter,
  utcMicrosText,
  withinM,
} from "./sql";
import {
  checkRouteDrains,
  computeStreetRuns,
  drainsAlongLine,
  lineCheck,
  orderDrainsAlongLine,
} from "./transect-route";

// Making, changing and reading transects. Lock order, in every writer: the transect's row (an
// update), then `lockOrganizationTransects`, then `lockOrganizationDrains`. An import takes its
// import row before `lockOrganizationDrains`, so no two writers wait for each other in a circle.

/** First key of the advisory lock that serializes changes to one organization's transects. */
export const TRANSECTS_LOCK_NAMESPACE = 7_301_300;

/** Takes the organization's transects lock until the transaction ends. */
export async function lockOrganizationTransects(
  tx: DbTransaction,
  organizationId: string,
): Promise<void> {
  await advisoryXactLock(tx, TRANSECTS_LOCK_NAMESPACE, organizationId);
}

export type TransectErrorCode =
  | "transect_not_found"
  | "working_group_not_found"
  | "name_taken"
  | "transect_changed"
  | "unknown_drains"
  | "drain_not_along_line"
  | "invalid_line";

export class TransectError extends Error {
  /** Indexes into `route.drainIds`, for `unknown_drains` and `drain_not_along_line`. */
  readonly indexes?: number[];
  /** Why the line cannot be a transect, for `invalid_line`. */
  readonly line?: "empty" | "too_long";

  constructor(
    readonly code: TransectErrorCode,
    extra: { indexes?: number[]; line?: "empty" | "too_long" } = {},
  ) {
    super(`Transect error: ${code}`);
    this.name = "TransectError";
    if (extra.indexes) this.indexes = extra.indexes;
    if (extra.line) this.line = extra.line;
  }
}

export type TransectInput = {
  name: string;
  workingGroupId: string;
  active: boolean;
  route: TransectRoute;
};

export type TransectDrainRecord = TransectDrain;

export type TransectRecord = Omit<Transect, "mayEdit"> & { workingGroupId: string };

/** The schema's GeoJSON types allow any number of values per position; ours are pairs. */
function asLineString(line: { coordinates: number[][] }): LineString {
  return { type: "LineString", coordinates: line.coordinates.map(([x, y]) => [x!, y!]) };
}
function asMultiPoint(points: { coordinates: number[][] }): MultiPoint {
  return { type: "MultiPoint", coordinates: points.coordinates.map(([x, y]) => [x!, y!]) };
}

/** `updated_at` as text with six decimals in UTC, made by PostgreSQL, never by a JavaScript Date. */
const updatedAtText = utcMicrosText(transects.updatedAt);

async function requireWorkingGroupOf(
  tx: DbTransaction,
  workingGroupId: string,
  organizationId: string,
): Promise<void> {
  const [group] = await tx
    .select({ id: workingGroups.id })
    .from(workingGroups)
    .where(
      and(eq(workingGroups.id, workingGroupId), eq(workingGroups.organizationId, organizationId)),
    );
  if (!group) throw new TransectError("working_group_not_found");
}

type PreparedRoute = {
  line: LineString;
  waypoints: MultiPoint;
  lengthM: number;
  orderedDrainIds: string[];
};

/**
 * Checks a route and puts its drains in walking order. Takes `lockOrganizationDrains`, so an import
 * cannot move a drain between the check and the commit.
 */
async function prepareRoute(
  tx: DbTransaction,
  organizationId: string,
  route: TransectRoute,
): Promise<PreparedRoute> {
  const checked = await lineCheck(tx, route.line);
  if ("problem" in checked) throw new TransectError("invalid_line", { line: checked.problem });
  await lockOrganizationDrains(tx, organizationId);
  const { unknown, notAlong } = await checkRouteDrains(tx, {
    organizationId,
    line: route.line,
    drainIds: route.drainIds,
  });
  if (unknown.length > 0) throw new TransectError("unknown_drains", { indexes: unknown });
  if (notAlong.length > 0) throw new TransectError("drain_not_along_line", { indexes: notAlong });
  const orderedDrainIds = await orderDrainsAlongLine(tx, {
    line: route.line,
    drainIds: route.drainIds,
  });
  return {
    line: route.line,
    waypoints: route.waypoints,
    lengthM: checked.lengthM,
    orderedDrainIds,
  };
}

async function insertTransectDrains(
  tx: DbTransaction,
  transectId: string,
  orderedDrainIds: readonly string[],
): Promise<void> {
  if (orderedDrainIds.length === 0) return;
  await tx
    .insert(transectDrains)
    .values(orderedDrainIds.map((drainId, i) => ({ transectId, drainId, position: i + 1 })));
}

/** The first colour no transect of the organization uses, else the least used, earliest first. */
async function nextColor(tx: DbTransaction, organizationId: string): Promise<string> {
  const used = await tx
    .select({ color: transects.color, n: count() })
    .from(transects)
    .where(eq(transects.organizationId, organizationId))
    .groupBy(transects.color);
  const counts = new Map(used.map((row) => [row.color, row.n]));
  let best: string = TRANSECT_COLORS[0];
  for (const color of TRANSECT_COLORS) {
    if ((counts.get(color) ?? 0) < (counts.get(best) ?? 0)) best = color;
  }
  return best;
}

function rethrowNameTaken(error: unknown): never {
  if (isUniqueViolation(error, "transects_name_key")) throw new TransectError("name_taken");
  throw error;
}

/**
 * Makes a transect with its drains in walking order. Throws `TransectError`; writes
 * `transect.created` and sends `transects-changed`.
 */
export async function createTransect(
  db: Db,
  input: TransectInput & { organizationId: string; kind: TransectKind },
  actor: AuditActor,
): Promise<{ transectId: string }> {
  const { organizationId } = input;
  try {
    return await db.transaction(async (tx) => {
      await requireWorkingGroupOf(tx, input.workingGroupId, organizationId);
      await lockOrganizationTransects(tx, organizationId);
      const name = normalizeName(input.name);
      const route = await prepareRoute(tx, organizationId, input.route);
      const color = await nextColor(tx, organizationId);
      const [row] = await tx
        .insert(transects)
        .values({
          organizationId,
          workingGroupId: input.workingGroupId,
          kind: input.kind,
          name,
          line: route.line,
          waypoints: route.waypoints,
          lengthM: route.lengthM,
          streetRuns: await computeStreetRuns(tx, route.line),
          color,
          active: input.active,
        })
        .returning({ id: transects.id });
      const transectId = row!.id;
      await insertTransectDrains(tx, transectId, route.orderedDrainIds);
      await recordAudit(tx, {
        actor,
        organizationId,
        action: "transect.created",
        subject: { type: "transect", id: transectId },
        details: {
          transectName: name,
          workingGroupId: input.workingGroupId,
          kind: input.kind,
          drainCount: route.orderedDrainIds.length,
        },
      });
      await notifyTransectsChanged(tx, organizationId);
      return { transectId };
    });
  } catch (error) {
    rethrowNameTaken(error);
  }
}

const sameCoordinates = (a: { coordinates: unknown }, b: { coordinates: unknown }) =>
  JSON.stringify(a.coordinates) === JSON.stringify(b.coordinates);

/**
 * Changes the fields present in `patch`. A save that changes nothing answers `changed: false`
 * whatever its `updatedAt`, so the same body sent twice is no conflict; otherwise `updatedAt` must
 * equal the stored one (`transect_changed`). A route that is not sent is not checked again.
 */
export async function updateTransect(
  db: Db,
  input: { transectId: string; updatedAt: string; patch: Partial<TransectInput> },
  actor: AuditActor,
): Promise<{ changed: boolean }> {
  const { transectId, patch } = input;
  try {
    return await db.transaction(async (tx) => {
      const [stored] = await tx
        .select({
          organizationId: transects.organizationId,
          workingGroupId: transects.workingGroupId,
          name: transects.name,
          active: transects.active,
          line: transects.line,
          waypoints: transects.waypoints,
        })
        .from(transects)
        .where(eq(transects.id, transectId))
        .for("update");
      if (!stored) throw new TransectError("transect_not_found");
      const { organizationId } = stored;
      await lockOrganizationTransects(tx, organizationId);

      const name = patch.name === undefined ? stored.name : normalizeName(patch.name);
      const workingGroupId = patch.workingGroupId ?? stored.workingGroupId;
      if (workingGroupId !== stored.workingGroupId) {
        await requireWorkingGroupOf(tx, workingGroupId, organizationId);
      }
      const active = patch.active ?? stored.active;
      let route: PreparedRoute | null = null;
      if (patch.route) {
        const prepared = await prepareRoute(tx, organizationId, patch.route);
        const storedDrainIds = (
          await tx
            .select({ drainId: transectDrains.drainId })
            .from(transectDrains)
            .where(eq(transectDrains.transectId, transectId))
            .orderBy(asc(transectDrains.position))
        ).map((row) => row.drainId);
        const routeChanged =
          !sameCoordinates(prepared.line, stored.line) ||
          !sameCoordinates(prepared.waypoints, stored.waypoints) ||
          JSON.stringify(prepared.orderedDrainIds) !== JSON.stringify(storedDrainIds);
        if (routeChanged) route = prepared;
      }

      const details: AuditDetails = {};
      if (name !== stored.name) {
        details.transectNameFrom = stored.name;
        details.transectNameTo = name;
      }
      if (workingGroupId !== stored.workingGroupId) {
        details.workingGroupFrom = stored.workingGroupId;
        details.workingGroupTo = workingGroupId;
      }
      if (route) details.routeChanged = true;
      const activeChanged = active !== stored.active;
      if (Object.keys(details).length === 0 && !activeChanged) return { changed: false };

      const [fresh] = await tx
        .select({ fresh: eq(transects.updatedAt, cast(input.updatedAt, "timestamptz")) })
        .from(transects)
        .where(eq(transects.id, transectId));
      if (!fresh!.fresh) throw new TransectError("transect_changed");

      await tx
        .update(transects)
        .set({
          name,
          workingGroupId,
          active,
          updatedAt: now(),
          ...(route
            ? {
                line: route.line,
                waypoints: route.waypoints,
                lengthM: route.lengthM,
                streetRuns: await computeStreetRuns(tx, route.line),
              }
            : {}),
        })
        .where(eq(transects.id, transectId));
      if (route) {
        // `transect_drains_position_key` is not deferrable: delete, then insert.
        await tx.delete(transectDrains).where(eq(transectDrains.transectId, transectId));
        await insertTransectDrains(tx, transectId, route.orderedDrainIds);
      }

      const subject = { type: "transect", id: transectId } as const;
      if (Object.keys(details).length > 0) {
        await recordAudit(tx, {
          actor,
          organizationId,
          action: "transect.updated",
          subject,
          details: { ...details, workingGroupId },
        });
      }
      if (activeChanged) {
        await recordAudit(tx, {
          actor,
          organizationId,
          action: active ? "transect.activated" : "transect.deactivated",
          subject,
          details: { workingGroupId },
        });
      }
      await notifyTransectsChanged(tx, organizationId);
      return { changed: true };
    });
  } catch (error) {
    rethrowNameTaken(error);
  }
}

type DrainRow = {
  id: string;
  municipalId: string;
  street: string | null;
  houseNumber: string | null;
  longitude: number;
  latitude: number;
  position: number | null;
  along: boolean;
};

function toDrainRecord(row: DrainRow): TransectDrainRecord {
  return {
    id: row.id,
    municipalId: row.municipalId,
    street: row.street,
    houseNumber: row.houseNumber,
    longitude: Number(row.longitude),
    latitude: Number(row.latitude),
    position: row.position === null ? null : Number(row.position),
    alongLine: row.along,
  };
}

const drainColumns = {
  id: drains.id,
  municipalId: drains.municipalId,
  street: drains.street,
  houseNumber: drains.houseNumber,
  longitude: longitudeOf(drains.location),
  latitude: latitudeOf(drains.location),
};

/**
 * The transect with its working group's name, its drains in walking order (each saying whether it
 * is still along the line), the organization's other drains along the line, and its status and
 * running rounds at `now` as `viewer` may know them; null when there is none.
 */
export async function getTransect(
  db: Db,
  transectId: string,
  input: { viewer: CheckViewer; now: Date },
): Promise<TransectRecord | null> {
  const [row] = await db
    .select({
      id: transects.id,
      organizationId: transects.organizationId,
      workingGroupId: transects.workingGroupId,
      workingGroupName: workingGroups.name,
      kind: transects.kind,
      name: transects.name,
      color: transects.color,
      active: transects.active,
      lengthM: transects.lengthM,
      line: transects.line,
      waypoints: transects.waypoints,
      updatedAt: updatedAtText,
    })
    .from(transects)
    .innerJoin(workingGroups, eq(workingGroups.id, transects.workingGroupId))
    .where(eq(transects.id, transectId));
  if (!row) return null;

  const own = await db
    .select({
      ...drainColumns,
      position: transectDrains.position,
      along: withinM(drains.location, transects.line, ALONG_TRANSECT_M),
    })
    .from(transectDrains)
    .innerJoin(drains, eq(drains.id, transectDrains.drainId))
    .innerJoin(transects, eq(transects.id, transectDrains.transectId))
    .where(eq(transectDrains.transectId, transectId))
    .orderBy(transectDrains.position);
  const ownDrains = own.map(toDrainRecord);

  const alongIds = await drainsAlongLine(db, {
    organizationId: row.organizationId,
    line: asLineString(row.line),
    exceptIds: ownDrains.map((d) => d.id),
  });
  let alongDrains: TransectDrainRecord[] = [];
  if (alongIds.length > 0) {
    const along = await db.select(drainColumns).from(drains).where(inArray(drains.id, alongIds));
    const byId = new Map(
      along.map((r) => [r.id, toDrainRecord({ ...r, position: null, along: true })]),
    );
    alongDrains = alongIds.flatMap((id) => byId.get(id) ?? []);
  }

  const checks = await routeCheckInfo(db, {
    organizationId: row.organizationId,
    transectIds: [row.id],
    ...input,
  });

  const { workingGroupName, ...rest } = row;
  return {
    ...rest,
    ...checks.get(row.id)!,
    kind: row.kind as TransectKind,
    line: asLineString(row.line),
    waypoints: asMultiPoint(row.waypoints),
    workingGroup: { id: row.workingGroupId, name: workingGroupName },
    drains: ownDrains,
    alongDrains,
  };
}

type ListFilter = { organizationId: string; search?: string; workingGroupId?: string };
/** Who looks and when: each transect's status and running rounds follow from them. */
type Seen = { viewer: CheckViewer; now: Date };

function matching(input: ListFilter): SQL {
  const conditions: SQL[] = [eq(transects.organizationId, input.organizationId)];
  const q = input.search?.trim();
  if (q) conditions.push(ilike(transects.name, `%${escapeLike(q)}%`));
  if (input.workingGroupId) conditions.push(eq(transects.workingGroupId, input.workingGroupId));
  return and(...conditions) as SQL;
}

const dutchName = dutchOrder(transects.name);

/** The number of drains on each transect, for a `crossJoinLateral` after `transects`. */
const drainCountOf = new QueryBuilder()
  .select({ drainCount: count().as("drain_count") })
  .from(transectDrains)
  .where(eq(transectDrains.transectId, transects.id))
  .as("drain_count_of");

const summaryColumns = {
  id: transects.id,
  name: transects.name,
  kind: transects.kind,
  color: transects.color,
  active: transects.active,
  workingGroupId: transects.workingGroupId,
  workingGroupName: workingGroups.name,
  drainCount: drainCountOf.drainCount,
  lengthM: transects.lengthM,
};

type SummaryRow = {
  id: string;
  name: string;
  kind: string;
  color: string;
  active: boolean;
  workingGroupId: string;
  workingGroupName: string;
  drainCount: number;
  lengthM: number;
};

function toSummary(row: SummaryRow, checks: Map<string, RouteCheckInfo>): TransectSummary {
  return {
    id: row.id,
    name: row.name,
    kind: row.kind as TransectKind,
    color: row.color,
    active: row.active,
    workingGroup: { id: row.workingGroupId, name: row.workingGroupName },
    drainCount: Number(row.drainCount),
    lengthM: row.lengthM,
    ...checks.get(row.id)!,
  };
}

/** The status and running rounds of these transects of the filter's organization. */
const checksOf = (db: Db, input: ListFilter & Seen, rows: { id: string }[]) =>
  routeCheckInfo(db, {
    organizationId: input.organizationId,
    transectIds: rows.map((row) => row.id),
    viewer: input.viewer,
    now: input.now,
  });

/**
 * One page of an organization's transects (inactive ones too), by name in Dutch order, then ID,
 * each with its status and running rounds at `now` as `viewer` may know them.
 */
export async function listTransects(
  db: Db,
  input: ListFilter & Seen & { cursor?: string; pageSize?: number },
): Promise<{ transects: TransectSummary[]; nextCursor: string | null; matchingCount: number }> {
  const pageSize = input.pageSize ?? TRANSECTS_PAGE_SIZE;
  const after = requireOrderCursor(input.cursor);
  const where = matching(input);
  // The shared order cursor's `municipalId` field carries the transect's name here.
  const page = after
    ? and(
        where,
        rowAfter(
          [dutchName, transects.id],
          [dutchOrder(cast(after.municipalId, "text")), cast(after.id, "uuid")],
        ),
      )
    : where;
  const [rows, counted] = await Promise.all([
    db
      .select(summaryColumns)
      .from(transects)
      .innerJoin(workingGroups, eq(workingGroups.id, transects.workingGroupId))
      .crossJoinLateral(drainCountOf)
      .where(page)
      .orderBy(dutchName, transects.id)
      .limit(pageSize + 1),
    db.select({ n: count() }).from(transects).where(where),
  ]);
  const shown = rows.slice(0, pageSize);
  const last = shown.at(-1);
  const checks = await checksOf(db, input, shown);
  return {
    transects: shown.map((row) => toSummary(row, checks)),
    nextCursor: rows.length > pageSize && last ? encodeOrderCursor(last.name, last.id) : null,
    matchingCount: counted[0]?.n ?? 0,
  };
}

/**
 * Every matching transect with its line, status and running rounds, in the order of the list;
 * `active` leaves out the others.
 */
export async function listTransectMap(
  db: Db,
  input: ListFilter & Seen & { status: "all" | "active" },
): Promise<TransectMapItem[]> {
  const where = matching(input);
  const rows = await db
    .select({ ...summaryColumns, line: transects.line })
    .from(transects)
    .innerJoin(workingGroups, eq(workingGroups.id, transects.workingGroupId))
    .crossJoinLateral(drainCountOf)
    .where(input.status === "active" ? and(where, eq(transects.active, true)) : where)
    .orderBy(dutchName, transects.id);
  const checks = await checksOf(db, input, rows);
  return rows.map((row) => ({ ...toSummary(row, checks), line: asLineString(row.line) }));
}
