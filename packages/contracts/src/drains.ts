import { z } from "zod";
import { drainCheckStatusSchema } from "./drain-checks";

/** A drain is far from a street above this distance, in meters. */
export const FAR_FROM_STREET_M = 15;
export const DRAINS_PAGE_SIZE = 50;

export const drainSchema = z
  .object({
    id: z.string(),
    organizationId: z.string(),
    municipalId: z.string(),
    type: z.string().nullable(),
    street: z.string().nullable(),
    houseNumber: z.string().nullable(),
    location: z.object({ longitude: z.number(), latitude: z.number() }),
    distanceToStreetM: z.number().nullable(),
    farFromStreet: z.boolean(),
    transects: z.array(z.object({ id: z.string(), name: z.string(), color: z.string() })),
    checkStatus: drainCheckStatusSchema,
    /** The drain's checks of this season, failed ones included and removed ones left out. */
    seasonCheckCount: z.number().int(),
  })
  .meta({ id: "Drain" });
export type Drain = z.infer<typeof drainSchema>;

export const drainListFilterSchema = z
  .enum(["all", "notInTransect", "farFromStreet", "due", "failedThreeTimes"])
  .meta({ id: "DrainListFilter" });
export type DrainListFilter = z.infer<typeof drainListFilterSchema>;

export const drainListQuerySchema = z.strictObject({
  search: z.string().trim().max(100).optional(),
  filter: drainListFilterSchema.default("all"),
  cursor: z.string().max(400).optional(),
});
export type DrainListQuery = z.infer<typeof drainListQuerySchema>;

export const drainListResponseSchema = z
  .object({
    drains: z.array(drainSchema),
    nextCursor: z.string().nullable(),
    /** How many drains match the search and the filter, over all pages: the list's "n gevonden". */
    matchingCount: z.number().int(),
    /** How many drains the organization has, whatever the search and the filter: the page's subtitle. */
    organizationCount: z.number().int(),
  })
  .meta({ id: "DrainListResponse" });
export type DrainListResponse = z.infer<typeof drainListResponseSchema>;

export const drainMapPointSchema = z
  .object({
    id: z.string(),
    municipalId: z.string(),
    street: z.string().nullable(),
    houseNumber: z.string().nullable(),
    longitude: z.number(),
    latitude: z.number(),
    farFromStreet: z.boolean(),
    transectColor: z.string().nullable(),
    /** For the popup only: the map's colors stay those of the transects. */
    checkStatus: drainCheckStatusSchema,
  })
  .meta({ id: "DrainMapPoint" });
export type DrainMapPoint = z.infer<typeof drainMapPointSchema>;

export const drainMapResponseSchema = z
  .object({ drains: z.array(drainMapPointSchema) })
  .meta({ id: "DrainMapResponse" });
export type DrainMapResponse = z.infer<typeof drainMapResponseSchema>;

export const drainMapQuerySchema = drainListQuerySchema.omit({ cursor: true });
export type DrainMapQuery = z.infer<typeof drainMapQuerySchema>;
