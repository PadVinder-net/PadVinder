import { gunzipSync, gzipSync } from "node:zlib";
import { eq, sql } from "drizzle-orm";
import {
  DRAIN_IMPORT_EXPIRY_DAYS,
  drainFileName,
  MAX_DRAIN_FILE_BYTES,
  MAX_DRAIN_FILE_ISSUES,
  NETHERLANDS_BOUNDS,
  parseDrainFile,
  type DrainFileIssue,
  type DrainSrid,
} from "@padvinder/contracts";
import type { Db, DbTransaction } from "./client";
import { recordAudit, type AuditActor } from "./audit-log";
import type { QueueDrainImport } from "./drain-import-jobs";
import { drainsStamp, lockOrganizationDrains } from "./drains-lock";
import { notifyDrainsChanged } from "./notifications";
import { drainImportRows, drainImports } from "./schema";

/** Rows per insert: 7 parameters each stays far below PostgreSQL's limit of 65535. */
const ROW_BATCH = 2000;

export type DrainImportRecord = {
  id: string;
  organizationId: string;
  createdBy: string;
  createdAt: Date;
  updatedAt: Date;
  fileName: string;
  fileSizeBytes: number;
  srid: number;
  sridSource: "file" | "form";
  status: (typeof drainImports.$inferSelect)["status"];
  rowCount: number;
  streetsReadyAt: Date | null;
  readyAt: Date | null;
  failedAt: Date | null;
  appliedAt: Date | null;
  appliedBy: string | null;
  newCount: number | null;
  changedCount: number | null;
  unchangedCount: number | null;
  missingCount: number | null;
  farFromStreetCount: number | null;
  overviewDrainsStamp: string | null;
};

export type CreateDrainImportResult =
  | { outcome: "created"; drainImport: DrainImportRecord }
  | { outcome: "invalid_file"; issues: DrainFileIssue[] }
  | { outcome: "coordinate_system_required" };

/** Converts points to WGS84 with PostGIS, in input order. Never converts in JavaScript. */
export async function transformToWgs84(
  db: Db | DbTransaction,
  points: readonly { x: number; y: number }[],
  srid: DrainSrid,
): Promise<{ longitude: number; latitude: number }[]> {
  if (points.length === 0) return [];
  const xs = `{${points.map((p) => p.x).join(",")}}`;
  const ys = `{${points.map((p) => p.y).join(",")}}`;
  const result = await db.execute<{ longitude: number; latitude: number }>(sql`
    select st_x(g) as longitude, st_y(g) as latitude
    from (
      select st_transform(st_setsrid(st_makepoint(c.x, c.y), ${srid}::int), 4326) as g, c.n
      from unnest(${xs}::float8[], ${ys}::float8[]) with ordinality as c(x, y, n)
    ) t
    order by n
  `);
  return result.rows.map((r) => ({ longitude: Number(r.longitude), latitude: Number(r.latitude) }));
}

const columns = {
  id: drainImports.id,
  organizationId: drainImports.organizationId,
  createdBy: drainImports.createdBy,
  createdAt: drainImports.createdAt,
  updatedAt: drainImports.updatedAt,
  fileName: drainImports.fileName,
  fileSizeBytes: drainImports.fileSizeBytes,
  srid: drainImports.srid,
  sridSource: drainImports.sridSource,
  status: drainImports.status,
  rowCount: drainImports.rowCount,
  streetsReadyAt: drainImports.streetsReadyAt,
  readyAt: drainImports.readyAt,
  failedAt: drainImports.failedAt,
  appliedAt: drainImports.appliedAt,
  appliedBy: drainImports.appliedBy,
  newCount: drainImports.newCount,
  changedCount: drainImports.changedCount,
  unchangedCount: drainImports.unchangedCount,
  missingCount: drainImports.missingCount,
  farFromStreetCount: drainImports.farFromStreetCount,
  overviewDrainsStamp: drainImports.overviewDrainsStamp,
};

export async function getDrainImport(
  db: Db | DbTransaction,
  drainImportId: string,
): Promise<DrainImportRecord | null> {
  const [row] = await db
    .select(columns)
    .from(drainImports)
    .where(eq(drainImports.id, drainImportId));
  return (row as DrainImportRecord | undefined) ?? null;
}

const invalid = (issues: DrainFileIssue[]): CreateDrainImportResult => ({
  outcome: "invalid_file",
  issues,
});

/**
 * The log of the run that failed an import, gunzipped: a string, null when the import has none
 * (only a failed import holds one), undefined for an unknown ID. Never in an API answer.
 */
export async function getDrainImportErrorLog(
  db: Db,
  drainImportId: string,
): Promise<string | null | undefined> {
  const [row] = await db
    .select({ errorLogGzip: drainImports.errorLogGzip })
    .from(drainImports)
    .where(eq(drainImports.id, drainImportId));
  if (!row) return undefined;
  return row.errorLogGzip ? gunzipSync(row.errorLogGzip).toString("utf8") : null;
}

/**
 * Reads, converts and checks an uploaded drain file, and stores it with one row per feature in a
 * `preparing` import, queuing its preparation. Nothing is written when the file has an issue.
 */
export async function createDrainImport(
  db: Db,
  input: {
    organizationId: string;
    createdBy: string;
    fileName: string;
    file: Buffer;
    srid?: DrainSrid;
  },
  options: { queueDrainImport: QueueDrainImport },
): Promise<CreateDrainImportResult> {
  if (input.file.length > MAX_DRAIN_FILE_BYTES) {
    return invalid([{ path: "file", code: "too_large", message: "The file is too large" }]);
  }
  const parsed = parseDrainFile(input.file.toString("utf8"));
  if (!parsed.ok) return invalid(parsed.issues);

  if (parsed.srid !== null && input.srid !== undefined && parsed.srid !== input.srid) {
    return invalid([
      {
        path: "crs",
        code: "crs_conflict",
        message: "The file and the form name different coordinate systems",
      },
    ]);
  }
  const srid = parsed.srid ?? input.srid;
  if (srid === undefined) return { outcome: "coordinate_system_required" };
  const sridSource = parsed.srid !== null ? "file" : "form";

  const converted = await transformToWgs84(db, parsed.features, srid);
  const issues: DrainFileIssue[] = [];
  converted.forEach((p, i) => {
    const inside =
      p.longitude >= NETHERLANDS_BOUNDS.west &&
      p.longitude <= NETHERLANDS_BOUNDS.east &&
      p.latitude >= NETHERLANDS_BOUNDS.south &&
      p.latitude <= NETHERLANDS_BOUNDS.north;
    if (!inside && issues.length < MAX_DRAIN_FILE_ISSUES) {
      issues.push({
        path: `features.${parsed.features[i]!.index}.geometry`,
        code: "outside_netherlands",
        message: "The point lies outside the Netherlands: check the coordinate system",
      });
    }
  });
  if (issues.length > 0) return invalid(issues);

  const drainImport = await db.transaction(async (tx) => {
    const [created] = await tx
      .insert(drainImports)
      .values({
        organizationId: input.organizationId,
        createdBy: input.createdBy,
        fileName: drainFileName(input.fileName),
        fileGzip: gzipSync(input.file),
        fileSizeBytes: input.file.length,
        srid,
        sridSource,
        status: "preparing",
        rowCount: parsed.features.length,
      })
      .returning({ id: drainImports.id });
    const drainImportId = created!.id;
    for (let from = 0; from < parsed.features.length; from += ROW_BATCH) {
      await tx.insert(drainImportRows).values(
        parsed.features.slice(from, from + ROW_BATCH).map((feature, offset) => {
          const point = converted[from + offset]!;
          return {
            drainImportId,
            featureIndex: feature.index,
            municipalId: feature.municipalId,
            type: feature.type,
            originalX: feature.x,
            originalY: feature.y,
            location: { x: point.longitude, y: point.latitude },
          };
        }),
      );
    }
    await options.queueDrainImport(tx, { drainImportId });
    return (await getDrainImport(tx, drainImportId))!;
  });
  return { outcome: "created", drainImport };
}

export type ApplyDrainImportResult =
  | {
      outcome: "applied" | "already_applied" | "outdated" | "not_ready" | "closed";
      drainImport: DrainImportRecord;
    }
  | { outcome: "not_found" };

/**
 * Locks the import row, the same first step as the overview, so that both lock the import before
 * the organization's drains.
 */
async function lockImport(tx: DbTransaction, drainImportId: string) {
  const locked = await tx.execute<{
    organization_id: string;
    status: DrainImportRecord["status"];
    overview_drains_stamp: string | null;
  }>(sql`
    select organization_id, status, overview_drains_stamp
    from drain_imports where id = ${drainImportId} for update
  `);
  return locked.rows[0] ?? null;
}

/**
 * Applies a `ready` overview in one transaction: inserts the new drains and changes the changed
 * ones, each change with a revision. When the organization's drains or transects changed since the
 * overview was made (`drainsStamp`), nothing is applied: the import goes back to `preparing` and is queued again.
 */
export async function applyDrainImport(
  db: Db,
  input: { drainImportId: string },
  actor: AuditActor,
  options: { queueDrainImport: QueueDrainImport },
): Promise<ApplyDrainImportResult> {
  const id = input.drainImportId;
  return db.transaction(async (tx): Promise<ApplyDrainImportResult> => {
    const found = await lockImport(tx, id);
    if (!found) return { outcome: "not_found" };
    const current = async () => (await getDrainImport(tx, id))!;
    if (found.status === "applied") {
      return { outcome: "already_applied", drainImport: await current() };
    }
    if (found.status === "preparing" || found.status === "failed") {
      return { outcome: "not_ready", drainImport: await current() };
    }
    if (found.status !== "ready") return { outcome: "closed", drainImport: await current() };

    const organizationId = found.organization_id;
    await lockOrganizationDrains(tx, organizationId);

    if ((await drainsStamp(tx, organizationId)) !== found.overview_drains_stamp) {
      await tx.execute(sql`
        update drain_imports set status = 'preparing', streets_ready_at = null,
          new_count = null, changed_count = null, unchanged_count = null, missing_count = null,
          far_from_street_count = null, overview_drains_stamp = null, ready_at = null,
          updated_at = now()
        where id = ${id}
      `);
      await options.queueDrainImport(tx, { drainImportId: id });
      return { outcome: "outdated", drainImport: await current() };
    }

    const inserted = await tx.execute<{ id: string }>(sql`
      insert into drains (organization_id, municipal_id, location, original_x, original_y,
        original_srid, type, street, house_number, distance_to_street_m, created_by_import_id)
      select di.organization_id, r.municipal_id, r.location, r.original_x, r.original_y,
        di.srid, r.type, r.street, r.house_number, r.distance_to_street_m, di.id
      from drain_import_rows r join drain_imports di on di.id = r.drain_import_id
      where r.drain_import_id = ${id} and r.change = 'new'
      returning drains.id
    `);
    await tx.execute(sql`
      insert into drain_revisions (drain_id, drain_import_id, before, after)
      select d.id, di.id,
        (case when r.type_changed then jsonb_build_object('type', d.type) else '{}'::jsonb end) ||
        (case when r.moved_m is not null then jsonb_build_object(
          'location', jsonb_build_object('longitude', st_x(d.location), 'latitude', st_y(d.location)),
          'originalX', d.original_x, 'originalY', d.original_y, 'originalSrid', d.original_srid,
          'street', d.street, 'houseNumber', d.house_number,
          'distanceToStreetM', d.distance_to_street_m) else '{}'::jsonb end),
        (case when r.type_changed then jsonb_build_object('type', r.type) else '{}'::jsonb end) ||
        (case when r.moved_m is not null then jsonb_build_object(
          'location', jsonb_build_object('longitude', st_x(r.location), 'latitude', st_y(r.location)),
          'originalX', r.original_x, 'originalY', r.original_y, 'originalSrid', di.srid,
          'street', r.street, 'houseNumber', r.house_number,
          'distanceToStreetM', r.distance_to_street_m) else '{}'::jsonb end)
      from drain_import_rows r
      join drain_imports di on di.id = r.drain_import_id
      join drains d on d.id = r.drain_id
      where r.drain_import_id = ${id} and r.change = 'changed'
    `);
    const updated = await tx.execute<{ id: string }>(sql`
      update drains d set
        type = case when r.type_changed then r.type else d.type end,
        location = case when r.moved_m is not null then r.location else d.location end,
        original_x = case when r.moved_m is not null then r.original_x else d.original_x end,
        original_y = case when r.moved_m is not null then r.original_y else d.original_y end,
        original_srid = case when r.moved_m is not null then di.srid else d.original_srid end,
        street = case when r.moved_m is not null then r.street else d.street end,
        house_number = case when r.moved_m is not null then r.house_number else d.house_number end,
        distance_to_street_m =
          case when r.moved_m is not null then r.distance_to_street_m else d.distance_to_street_m end,
        updated_at = now()
      from drain_import_rows r join drain_imports di on di.id = r.drain_import_id
      where r.drain_id = d.id and r.drain_import_id = ${id} and r.change = 'changed'
      returning d.id
    `);
    await tx.execute(sql`
      update drain_imports set status = 'applied', applied_at = now(),
        applied_by = ${actor.kind === "user" ? actor.userId : null}, updated_at = now()
      where id = ${id}
    `);
    const applied = await current();
    if (inserted.rows.length + updated.rows.length > 0) {
      await recordAudit(tx, {
        actor,
        organizationId,
        action: "drain_import.applied",
        subject: { type: "drain_import", id },
        details: {
          newCount: applied.newCount ?? 0,
          changedCount: applied.changedCount ?? 0,
          unchangedCount: applied.unchangedCount ?? 0,
          missingCount: applied.missingCount ?? 0,
        },
      });
      await notifyDrainsChanged(tx, organizationId);
    }
    return { outcome: "applied", drainImport: applied };
  });
}

export type DrainImportChangeResult<Outcome extends string> =
  | { outcome: Outcome; drainImport: DrainImportRecord }
  | { outcome: "not_found" };

/** Throws the rows and the stored file away: an import that is `discarded` or `expired`. */
async function dropContents(tx: DbTransaction, ids: string[]): Promise<void> {
  if (ids.length === 0) return;
  const list = sql.join(
    ids.map((i) => sql`${i}::uuid`),
    sql`, `,
  );
  await tx.execute(sql`delete from drain_import_rows where drain_import_id in (${list})`);
  await tx.execute(
    sql`update drain_imports set file_gzip = null, error_log_gzip = null where id in (${list})`,
  );
}

/** Discards an import that is not applied yet: its rows and file go. Safe to repeat. */
export async function discardDrainImport(
  db: Db,
  drainImportId: string,
): Promise<DrainImportChangeResult<"discarded" | "unchanged" | "closed">> {
  return db.transaction(async (tx) => {
    const found = await lockImport(tx, drainImportId);
    if (!found) return { outcome: "not_found" } as const;
    const current = async () => (await getDrainImport(tx, drainImportId))!;
    if (found.status === "discarded" || found.status === "expired") {
      return { outcome: "unchanged", drainImport: await current() } as const;
    }
    if (found.status === "applied") {
      return { outcome: "closed", drainImport: await current() } as const;
    }
    await tx.execute(sql`
      update drain_imports set status = 'discarded', updated_at = now() where id = ${drainImportId}
    `);
    await dropContents(tx, [drainImportId]);
    return { outcome: "discarded", drainImport: await current() } as const;
  });
}

/** Queues a `failed` import again as `preparing`. */
export async function retryDrainImport(
  db: Db,
  drainImportId: string,
  options: { queueDrainImport: QueueDrainImport },
): Promise<DrainImportChangeResult<"queued" | "unchanged" | "closed">> {
  return db.transaction(async (tx) => {
    const found = await lockImport(tx, drainImportId);
    if (!found) return { outcome: "not_found" } as const;
    if (found.status === "preparing" || found.status === "ready") {
      return {
        outcome: "unchanged",
        drainImport: (await getDrainImport(tx, drainImportId))!,
      } as const;
    }
    if (found.status !== "failed") {
      return {
        outcome: "closed",
        drainImport: (await getDrainImport(tx, drainImportId))!,
      } as const;
    }
    await tx.execute(sql`
      update drain_imports set status = 'preparing', failed_at = null, streets_ready_at = null,
        error_log_gzip = null, updated_at = now()
      where id = ${drainImportId}
    `);
    await options.queueDrainImport(tx, { drainImportId });
    return { outcome: "queued", drainImport: (await getDrainImport(tx, drainImportId))! } as const;
  });
}

/** Expires the overviews that waited more than `DRAIN_IMPORT_EXPIRY_DAYS` days; returns how many. */
export async function expireDrainImports(db: Db, now: Date): Promise<number> {
  return db.transaction(async (tx) => {
    const expired = await tx.execute<{ id: string }>(sql`
      update drain_imports set status = 'expired', updated_at = now()
      where status in ('preparing', 'ready', 'failed')
        and coalesce(ready_at, created_at) <
          ${now.toISOString()}::timestamptz - make_interval(days => ${DRAIN_IMPORT_EXPIRY_DAYS}::int)
      returning id
    `);
    await dropContents(
      tx,
      expired.rows.map((r) => r.id),
    );
    return expired.rows.length;
  });
}
