import { gunzipSync, gzipSync } from "node:zlib";
import { and, eq, inArray, isNotNull, lt, type SQLWrapper } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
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
import { drainImportRows, drainImports, drainRevisions, drains } from "./schema";
import {
  caseWhen,
  coalesce,
  daysBefore,
  emptyJsonbObject,
  jsonbMerge,
  jsonbObject,
  latitudeOf,
  longitudeOf,
  now,
  pointToWgs84,
  unnestPoints,
} from "./sql";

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
  const c = unnestPoints(points);
  const converted = db
    .select({ g: pointToWgs84(c.x, c.y, srid).as("g"), n: c.n.as("n") })
    .from(c.source)
    .as("t");
  return db
    .select({ longitude: longitudeOf(converted.g), latitude: latitudeOf(converted.g) })
    .from(converted)
    .orderBy(converted.n);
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
  const [locked] = await tx
    .select({
      organizationId: drainImports.organizationId,
      status: drainImports.status,
      overviewDrainsStamp: drainImports.overviewDrainsStamp,
    })
    .from(drainImports)
    .where(eq(drainImports.id, drainImportId))
    .for("update");
  return locked ? { ...locked, status: locked.status as DrainImportRecord["status"] } : null;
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

    const organizationId = found.organizationId;
    await lockOrganizationDrains(tx, organizationId);

    if ((await drainsStamp(tx, organizationId)) !== found.overviewDrainsStamp) {
      await tx
        .update(drainImports)
        .set({
          status: "preparing",
          streetsReadyAt: null,
          newCount: null,
          changedCount: null,
          unchangedCount: null,
          missingCount: null,
          farFromStreetCount: null,
          overviewDrainsStamp: null,
          readyAt: null,
          updatedAt: now(),
        })
        .where(eq(drainImports.id, id));
      await options.queueDrainImport(tx, { drainImportId: id });
      return { outcome: "outdated", drainImport: await current() };
    }

    const r = drainImportRows;
    const di = drainImports;
    const inserted = await tx
      .insert(drains)
      .select(
        tx
          .select({
            organizationId: di.organizationId,
            municipalId: r.municipalId,
            location: r.location,
            originalX: r.originalX,
            originalY: r.originalY,
            originalSrid: di.srid,
            type: r.type,
            street: r.street,
            houseNumber: r.houseNumber,
            distanceToStreetM: r.distanceToStreetM,
            createdByImportId: di.id,
          })
          .from(r)
          .innerJoin(di, eq(di.id, r.drainImportId))
          .where(and(eq(r.drainImportId, id), eq(r.change, "new"))),
      )
      .returning({ id: drains.id });
    const d = alias(drains, "d");
    const moved = isNotNull(r.movedM);
    // What changed, as JSON: the type when it changed, the place and its street when it moved.
    const revision = (
      typeOf: SQLWrapper,
      place: {
        location: SQLWrapper;
        originalX: SQLWrapper;
        originalY: SQLWrapper;
        originalSrid: SQLWrapper;
        street: SQLWrapper;
        houseNumber: SQLWrapper;
        distanceToStreetM: SQLWrapper;
      },
    ) =>
      jsonbMerge(
        caseWhen(r.typeChanged, jsonbObject({ type: typeOf }), emptyJsonbObject()),
        caseWhen(
          moved,
          jsonbObject({
            location: jsonbObject({
              longitude: longitudeOf(place.location),
              latitude: latitudeOf(place.location),
            }),
            originalX: place.originalX,
            originalY: place.originalY,
            originalSrid: place.originalSrid,
            street: place.street,
            houseNumber: place.houseNumber,
            distanceToStreetM: place.distanceToStreetM,
          }),
          emptyJsonbObject(),
        ),
      );
    await tx.insert(drainRevisions).select(
      tx
        .select({
          drainId: d.id,
          drainImportId: di.id,
          before: revision(d.type, {
            location: d.location,
            originalX: d.originalX,
            originalY: d.originalY,
            originalSrid: d.originalSrid,
            street: d.street,
            houseNumber: d.houseNumber,
            distanceToStreetM: d.distanceToStreetM,
          }).as("before"),
          after: revision(r.type, {
            location: r.location,
            originalX: r.originalX,
            originalY: r.originalY,
            originalSrid: di.srid,
            street: r.street,
            houseNumber: r.houseNumber,
            distanceToStreetM: r.distanceToStreetM,
          }).as("after"),
        })
        .from(r)
        .innerJoin(di, eq(di.id, r.drainImportId))
        .innerJoin(d, eq(d.id, r.drainId))
        .where(and(eq(r.drainImportId, id), eq(r.change, "changed"))),
    );
    const unlessMoved = <T>(value: SQLWrapper, current: SQLWrapper) =>
      caseWhen<T>(moved, value, current);
    const updated = await tx
      .update(drains)
      .set({
        type: caseWhen(r.typeChanged, r.type, drains.type),
        location: unlessMoved(r.location, drains.location),
        originalX: unlessMoved(r.originalX, drains.originalX),
        originalY: unlessMoved(r.originalY, drains.originalY),
        originalSrid: unlessMoved(di.srid, drains.originalSrid),
        street: unlessMoved(r.street, drains.street),
        houseNumber: unlessMoved(r.houseNumber, drains.houseNumber),
        distanceToStreetM: unlessMoved(r.distanceToStreetM, drains.distanceToStreetM),
        updatedAt: now(),
      })
      .from(r)
      .innerJoin(di, eq(di.id, r.drainImportId))
      .where(and(eq(r.drainId, drains.id), eq(r.drainImportId, id), eq(r.change, "changed")))
      .returning({ id: drains.id });
    await tx
      .update(drainImports)
      .set({
        status: "applied",
        appliedAt: now(),
        appliedBy: actor.kind === "user" ? actor.userId : null,
        updatedAt: now(),
      })
      .where(eq(drainImports.id, id));
    const applied = await current();
    if (inserted.length + updated.length > 0) {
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
  await tx.delete(drainImportRows).where(inArray(drainImportRows.drainImportId, ids));
  await tx
    .update(drainImports)
    .set({ fileGzip: null, errorLogGzip: null })
    .where(inArray(drainImports.id, ids));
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
    await tx
      .update(drainImports)
      .set({ status: "discarded", updatedAt: now() })
      .where(eq(drainImports.id, drainImportId));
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
    await tx
      .update(drainImports)
      .set({
        status: "preparing",
        failedAt: null,
        streetsReadyAt: null,
        errorLogGzip: null,
        updatedAt: now(),
      })
      .where(eq(drainImports.id, drainImportId));
    await options.queueDrainImport(tx, { drainImportId });
    return { outcome: "queued", drainImport: (await getDrainImport(tx, drainImportId))! } as const;
  });
}

/** Expires the overviews that waited more than `DRAIN_IMPORT_EXPIRY_DAYS` days; returns how many. */
export async function expireDrainImports(db: Db, moment: Date): Promise<number> {
  return db.transaction(async (tx) => {
    const expired = await tx
      .update(drainImports)
      .set({ status: "expired", updatedAt: now() })
      .where(
        and(
          inArray(drainImports.status, ["preparing", "ready", "failed"]),
          lt(
            coalesce(drainImports.readyAt, drainImports.createdAt),
            daysBefore(moment, DRAIN_IMPORT_EXPIRY_DAYS),
          ),
        ),
      )
      .returning({ id: drainImports.id });
    await dropContents(
      tx,
      expired.map((r) => r.id),
    );
    return expired.length;
  });
}
