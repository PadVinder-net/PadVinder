import { z } from "zod";
import { drainCheckSchema, drainCheckStatusSchema } from "./drain-checks";
import { routeStatusSchema } from "./check-status";
import { runningRoundOnRouteSchema } from "./rounds";
import { lineStringSchema, transectKindSchema } from "./transects";

/** A route a drain is on. `shown` says whether the person sees that route (its line) in the answer. */
export const appMapDrainTransectSchema = z
  .object({
    id: z.string(),
    name: z.string(),
    color: z.string(),
    workingGroupName: z.string(),
    shown: z.boolean(),
  })
  .meta({ id: "AppMapDrainTransect" });
export type AppMapDrainTransect = z.infer<typeof appMapDrainTransectSchema>;

export const appMapDrainSchema = z
  .object({
    id: z.string(),
    municipalId: z.string(),
    type: z.string().nullable(),
    street: z.string().nullable(),
    houseNumber: z.string().nullable(),
    longitude: z.number(),
    latitude: z.number(),
    transects: z.array(appMapDrainTransectSchema),
    checkStatus: drainCheckStatusSchema,
    /** The person's own checks of this drain that may still change. */
    ownChecks: z.array(drainCheckSchema),
  })
  .meta({ id: "AppMapDrain" });
export type AppMapDrain = z.infer<typeof appMapDrainSchema>;

export const appMapTransectSchema = z
  .object({
    id: z.string(),
    name: z.string(),
    kind: transectKindSchema,
    color: z.string(),
    workingGroup: z.object({ id: z.string(), name: z.string() }),
    drainCount: z.number().int(),
    lengthM: z.number(),
    line: lineStringSchema,
    checkStatus: z.object({
      status: routeStatusSchema,
      decidingAttemptAt: z.iso.datetime({ offset: true }).nullable(),
    }),
    runningRounds: z.array(runningRoundOnRouteSchema),
  })
  .meta({ id: "AppMapTransect" });
export type AppMapTransect = z.infer<typeof appMapTransectSchema>;

export const appMapOrganizationSchema = z
  .object({
    id: z.string(),
    name: z.string(),
    drains: z.array(appMapDrainSchema),
    transects: z.array(appMapTransectSchema),
  })
  .meta({ id: "AppMapOrganization" });
export type AppMapOrganization = z.infer<typeof appMapOrganizationSchema>;

export const appMapResponseSchema = z
  .object({ organizations: z.array(appMapOrganizationSchema) })
  .meta({ id: "AppMap" });
export type AppMap = z.infer<typeof appMapResponseSchema>;
