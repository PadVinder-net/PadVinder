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
import { and, asc, eq, sql, type SQL } from "drizzle-orm";
import { normalizeName } from "./admin";
import { isUniqueViolation } from "./unique-violation";
import { recordAudit, type AuditActor, type AuditDetails } from "./audit-log";
import type { CheckViewer } from "./check-people";
import type { Db, DbTransaction } from "./client";
import { lockOrganizationDrains } from "./drains-lock";
import { notifyTransectsChanged } from "./notifications";
import { encodeOrderCursor, escapeLike, requireOrderCursor } from "./order-cursor";
import { routeCheckInfo, type RouteCheckInfo } from "./route-check-status";
import { transectDrains, transects, workingGroups } from "./schema";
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
  await tx.execute(
    sql`select pg_advisory_xact_lock(${TRANSECTS_LOCK_NAMESPACE}, hashtext(${organizationId}))`,
  );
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
const updatedAtText = sql<string>`to_char(${transects.updatedAt} at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`;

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
  const used = await tx.execute<{ color: string; n: number }>(sql`
    select color, count(*)::int as n from transects
    where organization_id = ${organizationId} group by color
  `);
  const counts = new Map(used.rows.map((row) => [row.color, Number(row.n)]));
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

      const fresh = await tx.execute<{ fresh: boolean }>(sql`
        select updated_at = ${input.updatedAt}::timestamptz as fresh
        from transects where id = ${transectId}
      `);
      if (!fresh.rows[0]!.fresh) throw new TransectError("transect_changed");

      await tx
        .update(transects)
        .set({
          name,
          workingGroupId,
          active,
          updatedAt: sql`now()`,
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
  municipal_id: string;
  street: string | null;
  house_number: string | null;
  longitude: number;
  latitude: number;
  position: number | null;
  along: boolean;
};

function toDrainRecord(row: DrainRow): TransectDrainRecord {
  return {
    id: row.id,
    municipalId: row.municipal_id,
    street: row.street,
    houseNumber: row.house_number,
    longitude: Number(row.longitude),
    latitude: Number(row.latitude),
    position: row.position === null ? null : Number(row.position),
    alongLine: row.along,
  };
}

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

  const own = await db.execute<DrainRow>(sql`
    select d.id, d.municipal_id, d.street, d.house_number,
      st_x(d.location) as longitude, st_y(d.location) as latitude, td.position,
      st_dwithin(d.location::geography, t.line::geography, ${ALONG_TRANSECT_M}::float8) as along
    from transect_drains td
    join drains d on d.id = td.drain_id
    join transects t on t.id = td.transect_id
    where td.transect_id = ${transectId}
    order by td.position
  `);
  const drains = own.rows.map(toDrainRecord);

  const alongIds = await drainsAlongLine(db, {
    organizationId: row.organizationId,
    line: asLineString(row.line),
    exceptIds: drains.map((d) => d.id),
  });
  let alongDrains: TransectDrainRecord[] = [];
  if (alongIds.length > 0) {
    const along = await db.execute<DrainRow>(sql`
      select d.id, d.municipal_id, d.street, d.house_number,
        st_x(d.location) as longitude, st_y(d.location) as latitude,
        null::int as position, true as along
      from drains d
      where d.id = any(${`{${alongIds.join(",")}}`}::uuid[])
    `);
    const byId = new Map(along.rows.map((r) => [r.id, toDrainRecord(r)]));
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
    drains,
    alongDrains,
  };
}

type ListFilter = { organizationId: string; search?: string; workingGroupId?: string };
/** Who looks and when: each transect's status and running rounds follow from them. */
type Seen = { viewer: CheckViewer; now: Date };

function matching(input: ListFilter): SQL {
  const conditions: SQL[] = [eq(transects.organizationId, input.organizationId)];
  const q = input.search?.trim();
  if (q) conditions.push(sql`${transects.name} ilike ${`%${escapeLike(q)}%`}`);
  if (input.workingGroupId) conditions.push(eq(transects.workingGroupId, input.workingGroupId));
  return and(...conditions) as SQL;
}

const dutchName = sql`${transects.name} collate "nl-NL-x-icu"`;

const summaryColumns = {
  id: transects.id,
  name: transects.name,
  kind: transects.kind,
  color: transects.color,
  active: transects.active,
  workingGroupId: transects.workingGroupId,
  workingGroupName: workingGroups.name,
  drainCount: sql<number>`(select count(*)::int from transect_drains td where td.transect_id = ${transects.id})`,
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
        sql`row(${dutchName}, ${transects.id}) > row(${after.municipalId} collate "nl-NL-x-icu", ${after.id}::uuid)`,
      )
    : where;
  const [rows, counted] = await Promise.all([
    db
      .select(summaryColumns)
      .from(transects)
      .innerJoin(workingGroups, eq(workingGroups.id, transects.workingGroupId))
      .where(page)
      .orderBy(dutchName, transects.id)
      .limit(pageSize + 1),
    db.execute<{ n: number }>(sql`select count(*)::int as n from transects where ${where}`),
  ]);
  const shown = rows.slice(0, pageSize);
  const last = shown.at(-1);
  const checks = await checksOf(db, input, shown);
  return {
    transects: shown.map((row) => toSummary(row, checks)),
    nextCursor: rows.length > pageSize && last ? encodeOrderCursor(last.name, last.id) : null,
    matchingCount: Number(counted.rows[0]?.n ?? 0),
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
    .where(input.status === "active" ? and(where, eq(transects.active, true)) : where)
    .orderBy(dutchName, transects.id);
  const checks = await checksOf(db, input, rows);
  return rows.map((row) => ({ ...toSummary(row, checks), line: asLineString(row.line) }));
}
