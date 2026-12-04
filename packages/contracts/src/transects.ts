import { z } from "zod";
import { routeStatusSchema } from "./check-status";
import { checkPersonSchema } from "./drain-checks";
import { NETHERLANDS_BOUNDS } from "./drain-file";

/** No orange, grey or red: those mean "ver van een straat", muted and the brand. */
export const TRANSECT_COLORS = [
  "#1e88e5",
  "#8e24aa",
  "#00897b",
  "#d81b60",
  "#3949ab",
  "#6d4c41",
  "#43a047",
  "#00acc1",
] as const;

/** A drain is along a transect within this distance of its line, in meters, on `geography`. */
export const ALONG_TRANSECT_M = 15;
export const MAX_TRANSECT_LENGTH_M = 5_000;
export const MAX_TRANSECT_WAYPOINTS = 50;
export const MAX_TRANSECT_LINE_COORDINATES = 1_000;
export const MAX_TRANSECT_DRAINS = 200;
export const TRANSECTS_PAGE_SIZE = 50;

const timestampSchema = z.iso.datetime({ offset: true });

export const transectKindSchema = z.enum(["drain", "regular"]).meta({ id: "TransectKind" });
export type TransectKind = z.infer<typeof transectKindSchema>;

/** A transect name: trimmed, 1 to 100 characters. An `@` is refused: the audit log refuses it. */
export const transectNameSchema = z
  .string()
  .trim()
  .min(1)
  .max(100)
  .refine((text) => !text.includes("@"), { message: "Cannot contain @" });

/** `[longitude, latitude]`, as in GeoJSON. */
export const positionSchema = z
  .tuple([z.number().finite(), z.number().finite()])
  .meta({ id: "Position" });
export type Position = z.infer<typeof positionSchema>;

export const lineStringSchema = z
  .object({ type: z.literal("LineString"), coordinates: z.array(positionSchema) })
  .meta({ id: "LineString" });
export type LineString = z.infer<typeof lineStringSchema>;

export const multiPointSchema = z
  .object({ type: z.literal("MultiPoint"), coordinates: z.array(positionSchema) })
  .meta({ id: "MultiPoint" });
export type MultiPoint = z.infer<typeof multiPointSchema>;

function insideNetherlands([longitude, latitude]: Position): boolean {
  return (
    longitude >= NETHERLANDS_BOUNDS.west &&
    longitude <= NETHERLANDS_BOUNDS.east &&
    latitude >= NETHERLANDS_BOUNDS.south &&
    latitude <= NETHERLANDS_BOUNDS.north
  );
}

export const transectRouteSchema = z
  .strictObject({
    waypoints: multiPointSchema,
    line: lineStringSchema,
    drainIds: z.array(z.uuid()).max(MAX_TRANSECT_DRAINS),
  })
  .superRefine((route, ctx) => {
    const { waypoints, line, drainIds } = route;
    if (waypoints.coordinates.length < 2 || waypoints.coordinates.length > MAX_TRANSECT_WAYPOINTS) {
      ctx.addIssue({
        code: "custom",
        path: ["waypoints", "coordinates"],
        message: `Needs 2 to ${MAX_TRANSECT_WAYPOINTS} waypoints`,
      });
    }
    if (line.coordinates.length < 2 || line.coordinates.length > MAX_TRANSECT_LINE_COORDINATES) {
      ctx.addIssue({
        code: "custom",
        path: ["line", "coordinates"],
        message: `Needs 2 to ${MAX_TRANSECT_LINE_COORDINATES} coordinates`,
      });
    }
    if (!waypoints.coordinates.every(insideNetherlands)) {
      ctx.addIssue({
        code: "custom",
        path: ["waypoints", "coordinates"],
        message: "A waypoint lies outside the Netherlands",
      });
    }
    if (!line.coordinates.every(insideNetherlands)) {
      ctx.addIssue({
        code: "custom",
        path: ["line", "coordinates"],
        message: "A coordinate of the line lies outside the Netherlands",
      });
    }
    if (new Set(drainIds).size !== drainIds.length) {
      ctx.addIssue({ code: "custom", path: ["drainIds"], message: "A drain is listed twice" });
    }
  })
  .meta({ id: "TransectRoute" });
export type TransectRoute = z.infer<typeof transectRouteSchema>;

const workingGroupRefSchema = z.object({ id: z.string(), name: z.string() });

/** A round on a route that has not ended, with its walker as the viewer may know them. */
export const runningRoundOnRouteSchema = z
  .object({
    id: z.uuid(),
    startedAt: timestampSchema,
    isOwn: z.boolean(),
    person: checkPersonSchema,
  })
  .meta({ id: "RunningRoundOnRoute" });
export type RunningRoundOnRoute = z.infer<typeof runningRoundOnRouteSchema>;

/** A route's status (`routeStatusFor`); `decidingAttemptAt` is null only while a round runs or while a drain of the route was never attempted. */
export const routeCheckStatusSchema = z.object({
  status: routeStatusSchema,
  decidingAttemptAt: timestampSchema.nullable(),
});
export type RouteCheckStatus = z.infer<typeof routeCheckStatusSchema>;

export const transectSummarySchema = z
  .object({
    id: z.string(),
    name: z.string(),
    kind: transectKindSchema,
    color: z.string(),
    active: z.boolean(),
    workingGroup: workingGroupRefSchema,
    drainCount: z.number().int(),
    lengthM: z.number(),
    checkStatus: routeCheckStatusSchema,
    /** Oldest first. */
    runningRounds: z.array(runningRoundOnRouteSchema),
  })
  .meta({ id: "TransectSummary" });
export type TransectSummary = z.infer<typeof transectSummarySchema>;

export const transectListQuerySchema = z.strictObject({
  search: z.string().trim().max(100).optional(),
  workingGroupId: z.uuid().optional(),
  cursor: z.string().max(400).optional(),
});
export type TransectListQuery = z.infer<typeof transectListQuerySchema>;

export const transectListResponseSchema = z
  .object({
    transects: z.array(transectSummarySchema),
    nextCursor: z.string().nullable(),
    matchingCount: z.number().int(),
  })
  .meta({ id: "TransectListResponse" });
export type TransectListResponse = z.infer<typeof transectListResponseSchema>;

export const transectMapQuerySchema = z.strictObject({
  search: z.string().trim().max(100).optional(),
  workingGroupId: z.uuid().optional(),
  status: z.enum(["all", "active"]).default("all"),
});
export type TransectMapQuery = z.infer<typeof transectMapQuerySchema>;

export const transectMapItemSchema = transectSummarySchema
  .extend({ line: lineStringSchema })
  .meta({ id: "TransectMapItem" });
export type TransectMapItem = z.infer<typeof transectMapItemSchema>;

export const transectMapResponseSchema = z
  .object({ transects: z.array(transectMapItemSchema) })
  .meta({ id: "TransectMapResponse" });
export type TransectMapResponse = z.infer<typeof transectMapResponseSchema>;

export const transectDrainSchema = z
  .object({
    id: z.string(),
    municipalId: z.string(),
    street: z.string().nullable(),
    houseNumber: z.string().nullable(),
    longitude: z.number(),
    latitude: z.number(),
    /** 1-based on the transect; null for a drain along it but not on it. */
    position: z.number().int().nullable(),
    alongLine: z.boolean(),
  })
  .meta({ id: "TransectDrain" });
export type TransectDrain = z.infer<typeof transectDrainSchema>;

export const transectSchema = z
  .object({
    id: z.string(),
    organizationId: z.string(),
    workingGroup: workingGroupRefSchema,
    kind: transectKindSchema,
    name: z.string(),
    color: z.string(),
    active: z.boolean(),
    lengthM: z.number(),
    line: lineStringSchema,
    waypoints: multiPointSchema,
    drains: z.array(transectDrainSchema),
    alongDrains: z.array(transectDrainSchema),
    /** Six decimals, made by PostgreSQL. Clients send it back unchanged. */
    updatedAt: timestampSchema,
    mayEdit: z.boolean(),
    checkStatus: routeCheckStatusSchema,
    /** Oldest first. */
    runningRounds: z.array(runningRoundOnRouteSchema),
  })
  .meta({ id: "Transect" });
export type Transect = z.infer<typeof transectSchema>;

export const createTransectRequestSchema = z
  .strictObject({
    workingGroupId: z.uuid(),
    name: transectNameSchema,
    kind: z.literal("drain"),
    active: z.boolean().default(true),
    route: transectRouteSchema,
  })
  .meta({ id: "CreateTransectRequest" });
export type CreateTransectRequest = z.infer<typeof createTransectRequestSchema>;

export const updateTransectRequestSchema = z
  .strictObject({
    updatedAt: timestampSchema,
    name: transectNameSchema.optional(),
    workingGroupId: z.uuid().optional(),
    active: z.boolean().optional(),
    route: transectRouteSchema.optional(),
  })
  .refine(
    (body) =>
      body.name !== undefined ||
      body.workingGroupId !== undefined ||
      body.active !== undefined ||
      body.route !== undefined,
    { message: "Send at least one field besides updatedAt" },
  )
  .meta({ id: "UpdateTransectRequest" });
export type UpdateTransectRequest = z.infer<typeof updateTransectRequestSchema>;

export const streetNetworkQuerySchema = z.strictObject({ organizationId: z.uuid() });
export type StreetNetworkQuery = z.infer<typeof streetNetworkQuerySchema>;

export const streetNetworkResponseSchema = z
  .object({
    type: z.literal("FeatureCollection"),
    features: z.array(
      z.object({
        type: z.literal("Feature"),
        geometry: lineStringSchema,
        properties: z.object({ highway: z.string(), name: z.string().nullable() }),
      }),
    ),
  })
  .meta({ id: "StreetNetwork" });
export type StreetNetwork = z.infer<typeof streetNetworkResponseSchema>;
