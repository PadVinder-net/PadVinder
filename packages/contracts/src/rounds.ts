import { z } from "zod";
import { checkPersonSchema, drainCheckSchema } from "./drain-checks";
import { momentCursorSchema } from "./moment-cursor";
import { lineStringSchema, transectKindSchema } from "./transects";

const timestampSchema = z.iso.datetime({ offset: true });

export const startRoundRequestSchema = z
  .strictObject({ id: z.uuidv7(), transectId: z.uuid(), startedAt: timestampSchema })
  .meta({ id: "StartRoundRequest" });
export type StartRoundRequest = z.infer<typeof startRoundRequestSchema>;

export const stopRoundRequestSchema = z
  .strictObject({ endedAt: timestampSchema })
  .meta({ id: "StopRoundRequest" });
export type StopRoundRequest = z.infer<typeof stopRoundRequestSchema>;

export const roundSchema = z
  .object({
    id: z.uuid(),
    organizationId: z.uuid(),
    transectId: z.uuid(),
    startedAt: timestampSchema,
    endedAt: timestampSchema.nullable(),
    /** Who ended it: the person, or the system after an hour without activity or a new start. */
    endedBy: z.enum(["person", "system"]).nullable(),
    lastActivityAt: timestampSchema,
  })
  .meta({ id: "Round" });
export type Round = z.infer<typeof roundSchema>;

export const roundDrainSchema = z
  .object({
    id: z.uuid(),
    municipalId: z.string(),
    type: z.string().nullable(),
    street: z.string().nullable(),
    houseNumber: z.string().nullable(),
    longitude: z.number(),
    latitude: z.number(),
    /** The place on the route (walking order); null for a drain that is not on it. */
    position: z.number().int().nullable(),
  })
  .meta({ id: "RoundDrain" });
export type RoundDrain = z.infer<typeof roundDrainSchema>;

export const roundDetailSchema = z
  .object({
    round: roundSchema,
    transect: z.object({
      id: z.uuid(),
      name: z.string(),
      kind: transectKindSchema,
      color: z.string(),
      lengthM: z.number(),
      line: lineStringSchema,
    }),
    /** In walking order. */
    drains: z.array(roundDrainSchema),
    /** This round's checks, extra drains included, by `observedAt`. */
    checks: z.array(drainCheckSchema),
    /** Drains checked in this round that are not on the route; `position` is null. */
    extraDrains: z.array(roundDrainSchema),
  })
  .meta({ id: "RoundDetail" });
export type RoundDetail = z.infer<typeof roundDetailSchema>;

export const runningRoundResponseSchema = z
  .object({ round: roundSchema.extend({ transectName: z.string() }).nullable() })
  .meta({ id: "RunningRoundResponse" });
export type RunningRoundResponse = z.infer<typeof runningRoundResponseSchema>;

/** A round in the portal's list of a route's rounds. */
export const transectRoundListItemSchema = z
  .object({
    id: z.uuid(),
    startedAt: timestampSchema,
    /** Null while it runs. */
    endedAt: timestampSchema.nullable(),
    endedBy: z.enum(["person", "system"]).nullable(),
    person: checkPersonSchema,
    /** The drains checked in it, each once, whatever the outcome; removed checks left out. */
    drainCount: z.number().int(),
    /** Its checks with the outcome `failed`; removed checks left out. */
    failedCount: z.number().int(),
  })
  .meta({ id: "TransectRoundListItem" });
export type TransectRoundListItem = z.infer<typeof transectRoundListItemSchema>;

/** Rounds per page of a route's rounds. */
export const TRANSECT_ROUNDS_PAGE_SIZE = 50;

export const transectRoundListQuerySchema = z.strictObject({
  /** `nextCursor` of the previous page: `{startedAt}_{id}` of its last round. */
  cursor: momentCursorSchema.optional(),
});

/**
 * A route's rounds, newest first (by `startedAt`, then ID), running ones included, a page at a
 * time. `nextCursor` asks for the rounds after these; `null` on the last page.
 */
export const transectRoundListResponseSchema = z
  .object({
    rounds: z.array(transectRoundListItemSchema),
    nextCursor: z.string().nullable(),
  })
  .meta({ id: "TransectRoundListResponse" });
export type TransectRoundListResponse = z.infer<typeof transectRoundListResponseSchema>;
