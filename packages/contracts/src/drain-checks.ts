import { z } from "zod";
import { drainStatusSchema } from "./check-status";
import { momentCursorSchema } from "./moment-cursor";

const timestampSchema = z.iso.datetime({ offset: true });

export const drainCheckOutcomeSchema = z
  .enum(["animals", "empty", "failed"])
  .meta({ id: "DrainCheckOutcome" });
export type DrainCheckOutcome = z.infer<typeof drainCheckOutcomeSchema>;

export const failureReasonSchema = z
  .enum(["car_on_drain", "grate_stuck", "traffic", "water_or_leaves", "other"])
  .meta({ id: "FailureReason" });
export type FailureReason = z.infer<typeof failureReasonSchema>;

/** Trims, collapses runs of spaces and lowercases, so "Grote  MUIS" and "grote muis" are one name. */
export function normalizeOtherAnimalName(text: string): string {
  return text.trim().replace(/\s+/g, " ").toLowerCase();
}

/**
 * The name of an animal that is not on the species list: normalized, 1 to 50 characters, no `@`.
 * `overwrite`, not `transform`: the schema is also in answers, and the API encodes answers, which
 * a one-way transform refuses.
 */
export const otherAnimalNameSchema = z
  .string()
  .overwrite(normalizeOtherAnimalName)
  .min(1)
  .max(50)
  .refine((name) => !name.includes("@"), { message: "No @ in a name" });

const conditionSchema = z.enum(["alive", "dead"]);
const countSchema = z.number().int().min(1).max(999);

export const drainCheckAnimalSchema = z
  .discriminatedUnion("kind", [
    z.object({
      kind: z.literal("species"),
      speciesId: z.uuid(),
      condition: conditionSchema,
      count: countSchema,
    }),
    z.object({ kind: z.literal("unknown"), condition: conditionSchema, count: countSchema }),
    z.object({
      kind: z.literal("other"),
      otherName: otherAnimalNameSchema,
      condition: conditionSchema,
      count: countSchema,
    }),
  ])
  .meta({ id: "DrainCheckAnimal" });
export type DrainCheckAnimal = z.infer<typeof drainCheckAnimalSchema>;

export const MAX_CHECK_ANIMALS = 50;

export const FAILURE_TEXT_MAX_LENGTH = 200;
const failureTextSchema = z.string().trim().min(1).max(FAILURE_TEXT_MAX_LENGTH);
export const NOTE_MAX_LENGTH = 500;
const noteSchema = z.string().max(NOTE_MAX_LENGTH);

const drainCheckContentShape = {
  outcome: drainCheckOutcomeSchema,
  failureReason: failureReasonSchema.nullable(),
  failureText: failureTextSchema.nullable(),
  note: noteSchema.nullable(),
  animals: z.array(drainCheckAnimalSchema).max(MAX_CHECK_ANIMALS),
};

/** The key that makes two animals of one check the same: its kind or name, and its condition. */
function animalKey(animal: DrainCheckAnimal): string {
  const who =
    animal.kind === "species"
      ? `species:${animal.speciesId}`
      : animal.kind === "other"
        ? `other:${animal.otherName}`
        : "unknown";
  return `${who}|${animal.condition}`;
}

type CheckContent = {
  outcome: DrainCheckOutcome;
  failureReason: FailureReason | null;
  failureText: string | null;
  note: string | null;
  animals: DrainCheckAnimal[];
};

/** The rules between the fields of one check. Used on a new check and on a merged change. */
export function checkContentIssues(content: CheckContent): { path: string; message: string }[] {
  const issues: { path: string; message: string }[] = [];
  if ((content.outcome === "animals") !== content.animals.length > 0) {
    issues.push({ path: "animals", message: "Animals are needed exactly for outcome animals" });
  } else if (new Set(content.animals.map(animalKey)).size !== content.animals.length) {
    issues.push({ path: "animals", message: "The same animal and condition twice" });
  }
  if ((content.outcome === "failed") !== (content.failureReason !== null)) {
    issues.push({
      path: "failureReason",
      message: "A reason is needed exactly for outcome failed",
    });
  }
  if ((content.failureReason === "other") !== (content.failureText !== null)) {
    issues.push({
      path: "failureText",
      message: "A text is needed exactly for the reason other",
    });
  }
  return issues;
}

function refineContent(content: CheckContent, ctx: z.RefinementCtx): void {
  for (const issue of checkContentIssues(content)) {
    ctx.addIssue({ code: "custom", path: [issue.path], message: issue.message });
  }
}

export const drainCheckContentSchema = z.object(drainCheckContentShape).superRefine(refineContent);
export type DrainCheckContent = z.infer<typeof drainCheckContentSchema>;

export const checkLocationSchema = z
  .object({
    longitude: z.number().min(-180).max(180),
    latitude: z.number().min(-90).max(90),
    /** The GPS accuracy in meters, as the device reports it. */
    accuracyM: z.number().min(0),
  })
  .meta({ id: "CheckLocation" });
export type CheckLocation = z.infer<typeof checkLocationSchema>;

export const createDrainCheckRequestSchema = z
  .strictObject({
    id: z.uuidv7(),
    drainId: z.uuid(),
    roundId: z.uuid().nullable(),
    observedAt: timestampSchema,
    location: checkLocationSchema.nullable(),
    ...drainCheckContentShape,
  })
  .superRefine(refineContent)
  .meta({ id: "CreateDrainCheckRequest" });
export type CreateDrainCheckRequest = z.infer<typeof createDrainCheckRequestSchema>;

/**
 * A `PATCH` body: a present field changes, an absent one stays, `null` empties `failureReason`,
 * `failureText` or `note`, `animals` replaces the whole list. The rules between the fields
 * (`checkContentIssues`) are checked on the check after the change, not on this body.
 */
export const updateDrainCheckRequestSchema = z
  .strictObject({
    outcome: drainCheckOutcomeSchema.optional(),
    failureReason: failureReasonSchema.nullable().optional(),
    failureText: failureTextSchema.nullable().optional(),
    note: noteSchema.nullable().optional(),
    animals: z.array(drainCheckAnimalSchema).max(MAX_CHECK_ANIMALS).optional(),
  })
  .refine((body) => Object.values(body).some((value) => value !== undefined), {
    message: "Send at least one field",
  })
  .meta({ id: "UpdateDrainCheckRequest" });
export type UpdateDrainCheckRequest = z.infer<typeof updateDrainCheckRequestSchema>;

/** A drain check as its maker sees it. Never answered to anyone else. */
export const drainCheckSchema = z
  .object({
    id: z.uuid(),
    drainId: z.uuid(),
    roundId: z.uuid().nullable(),
    observedAt: timestampSchema,
    receivedAt: timestampSchema,
    updatedAt: timestampSchema,
    /** Whether the check was changed after it arrived (`updatedAt` after `receivedAt`). */
    changed: z.boolean(),
    outcome: drainCheckOutcomeSchema,
    failureReason: failureReasonSchema.nullable(),
    failureText: z.string().nullable(),
    note: z.string().nullable(),
    animals: z.array(drainCheckAnimalSchema),
    location: checkLocationSchema.nullable(),
    /** Until when its maker may still change it. */
    mayChangeUntil: timestampSchema,
  })
  .meta({ id: "DrainCheck" });
export type DrainCheck = z.infer<typeof drainCheckSchema>;

/** Who did something, as far as the viewer may know. Never a name outside the viewer's groups. */
export const checkPersonSchema = z
  .discriminatedUnion("kind", [
    z.object({ kind: z.literal("named"), name: z.string() }),
    z.object({ kind: z.literal("memberOf"), workingGroupName: z.string() }),
    z.object({ kind: z.literal("organizationAdmin") }),
    z.object({ kind: z.literal("formerMember") }),
    z.object({ kind: z.literal("deletedAccount") }),
  ])
  .meta({ id: "CheckPerson" });
export type CheckPerson = z.infer<typeof checkPersonSchema>;

export const drainCheckStatusSchema = z
  .object({
    status: drainStatusSchema,
    lastCheckedAt: timestampSchema.nullable(),
    lastAttempt: z
      .object({
        observedAt: timestampSchema,
        outcome: drainCheckOutcomeSchema,
        failureReason: failureReasonSchema.nullable(),
      })
      .nullable(),
    failedThreeTimes: z.boolean(),
  })
  .meta({ id: "DrainCheckStatus" });
export type DrainCheckStatus = z.infer<typeof drainCheckStatusSchema>;

export const animalSuggestionsResponseSchema = z
  .object({
    suggestions: z.array(
      z.discriminatedUnion("kind", [
        z.object({ kind: z.literal("species"), speciesId: z.uuid(), uses: z.number().int() }),
        z.object({ kind: z.literal("other"), otherName: z.string(), uses: z.number().int() }),
      ]),
    ),
  })
  .meta({ id: "AnimalSuggestions" });
export type AnimalSuggestions = z.infer<typeof animalSuggestionsResponseSchema>;

/**
 * A check in the list of a drain's checks, for coordinators and admins. No position and no user
 * ID: the maker is a `CheckPerson`.
 */
export const drainCheckListItemSchema = z
  .object({
    id: z.uuid(),
    observedAt: timestampSchema,
    person: checkPersonSchema,
    outcome: drainCheckOutcomeSchema,
    failureReason: failureReasonSchema.nullable(),
    failureText: z.string().nullable(),
    note: z.string().nullable(),
    /** Its maker changed it after it arrived. */
    changed: z.boolean(),
    /** It was made in a round. */
    inRound: z.boolean(),
    animals: z.array(
      z.object({
        kind: z.enum(["species", "unknown", "other"]),
        speciesId: z.uuid().nullable(),
        /** The species' Dutch name, the other animal's name, or `onbekend`. */
        name: z.string(),
        condition: conditionSchema,
        count: z.number().int(),
      }),
    ),
  })
  .meta({ id: "DrainCheckListItem" });
export type DrainCheckListItem = z.infer<typeof drainCheckListItemSchema>;

/** Checks per page of a drain's checks. */
export const DRAIN_CHECKS_PAGE_SIZE = 50;

export const drainCheckListQuerySchema = z.strictObject({
  /** The season to list; this season when absent. */
  season: z.coerce.number().int().min(2000).max(2100).optional(),
  /** `nextCursor` of the previous page: `{observedAt}_{id}` of its last check. */
  cursor: momentCursorSchema.optional(),
});

/**
 * A drain's checks of one season, newest first (by `observedAt`, then ID), a page at a time.
 * `nextCursor` asks for the checks after these; `null` on the last page.
 */
export const drainCheckListResponseSchema = z
  .object({
    season: z.number().int(),
    checks: z.array(drainCheckListItemSchema),
    nextCursor: z.string().nullable(),
  })
  .meta({ id: "DrainCheckListResponse" });
export type DrainCheckListResponse = z.infer<typeof drainCheckListResponseSchema>;
