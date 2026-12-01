import { gzipSync } from "node:zlib";
import { eq, sql } from "drizzle-orm";
import {
  drainFileName,
  MAX_DRAIN_FILE_BYTES,
  MAX_DRAIN_FILE_ISSUES,
  NETHERLANDS_BOUNDS,
  parseDrainFile,
  type DrainFileIssue,
  type DrainSrid,
} from "@padvinder/contracts";
import type { Db, DbTransaction } from "./client";
import type { QueueDrainImport } from "./drain-import-jobs";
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
