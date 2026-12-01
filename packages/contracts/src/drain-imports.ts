import { z } from "zod";
import { SUPPORTED_DRAIN_SRIDS } from "./drain-file";

/** A drain that moved at least this far, in meters, counts as changed. */
export const MOVE_THRESHOLD_M = 0.5;
export const DRAIN_IMPORT_ROWS_PAGE_SIZE = 50;
export const DRAIN_IMPORT_EXPIRY_DAYS = 7;

const timestampSchema = z.iso.datetime({ offset: true });

export const drainImportStatusSchema = z
  .enum(["preparing", "ready", "failed", "applied", "discarded", "expired"])
  .meta({ id: "DrainImportStatus" });
export type DrainImportStatus = z.infer<typeof drainImportStatusSchema>;

export const drainImportStageSchema = z
  .enum(["fetching_streets", "building_overview"])
  .meta({ id: "DrainImportStage" });
export type DrainImportStage = z.infer<typeof drainImportStageSchema>;

export const drainImportChangeSchema = z
  .enum(["new", "changed", "unchanged", "missing"])
  .meta({ id: "DrainImportChange" });
export type DrainImportChange = z.infer<typeof drainImportChangeSchema>;

/** `all` counts every row the table holds, missing rows too. */
export const drainImportCountsSchema = z
  .object({
    all: z.number().int(),
    new: z.number().int(),
    changed: z.number().int(),
    unchanged: z.number().int(),
    missing: z.number().int(),
    farFromStreet: z.number().int(),
  })
  .meta({ id: "DrainImportCounts" });
export type DrainImportCounts = z.infer<typeof drainImportCountsSchema>;

export const drainSridSchema = z.literal(SUPPORTED_DRAIN_SRIDS);

export const drainImportSchema = z
  .object({
    id: z.string(),
    organizationId: z.string(),
    fileName: z.string(),
    rowCount: z.number().int(),
    srid: drainSridSchema,
    sridSource: z.enum(["file", "form"]),
    status: drainImportStatusSchema,
    /** Only while preparing. */
    stage: drainImportStageSchema.nullable(),
    createdAt: timestampSchema,
    readyAt: timestampSchema.nullable(),
    appliedAt: timestampSchema.nullable(),
    /** Null until the overview is ready. */
    counts: drainImportCountsSchema.nullable(),
  })
  .meta({ id: "DrainImport" });
export type DrainImport = z.infer<typeof drainImportSchema>;

export const drainImportRowFilterSchema = z
  .enum(["all", "new", "changed", "unchanged", "missing", "farFromStreet"])
  .meta({ id: "DrainImportRowFilter" });
export type DrainImportRowFilter = z.infer<typeof drainImportRowFilterSchema>;

export const drainImportRowSchema = z
  .object({
    id: z.string(),
    municipalId: z.string(),
    change: drainImportChangeSchema,
    /** The stored type. */
    typeFrom: z.string().nullable(),
    /** The file's type. */
    typeTo: z.string().nullable(),
    typeChanged: z.boolean(),
    /** Only for a move. */
    movedM: z.number().nullable(),
    street: z.string().nullable(),
    houseNumber: z.string().nullable(),
    farFromStreet: z.boolean(),
    /** Transects the drain was along before the import and no longer is. */
    noLongerAlong: z.array(z.object({ transectId: z.string(), name: z.string() })),
  })
  .meta({ id: "DrainImportRow" });
export type DrainImportRow = z.infer<typeof drainImportRowSchema>;

export const drainImportRowsQuerySchema = z.strictObject({
  filter: drainImportRowFilterSchema.default("all"),
  cursor: z.string().max(400).optional(),
});
export type DrainImportRowsQuery = z.infer<typeof drainImportRowsQuerySchema>;

export const drainImportRowsResponseSchema = z
  .object({ rows: z.array(drainImportRowSchema), nextCursor: z.string().nullable() })
  .meta({ id: "DrainImportRowsResponse" });
export type DrainImportRowsResponse = z.infer<typeof drainImportRowsResponseSchema>;

export const drainImportMapChangeSchema = z
  .object({
    id: z.string(),
    municipalId: z.string(),
    longitude: z.number(),
    latitude: z.number(),
    change: drainImportChangeSchema,
    previous: z.object({ longitude: z.number(), latitude: z.number() }).nullable(),
  })
  .meta({ id: "DrainImportMapChange" });
export type DrainImportMapChange = z.infer<typeof drainImportMapChangeSchema>;

export const drainImportMapQuerySchema = z.strictObject({
  filter: drainImportRowFilterSchema.default("all"),
});
export type DrainImportMapQuery = z.infer<typeof drainImportMapQuerySchema>;

export const drainImportMapResponseSchema = z
  .object({ changes: z.array(drainImportMapChangeSchema) })
  .meta({ id: "DrainImportMapResponse" });
export type DrainImportMapResponse = z.infer<typeof drainImportMapResponseSchema>;
