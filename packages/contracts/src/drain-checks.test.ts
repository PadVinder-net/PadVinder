import { describe, expect, test } from "vitest";
import { z } from "zod";
import {
  createDrainCheckRequestSchema,
  drainCheckContentSchema,
  drainCheckSchema,
  normalizeOtherAnimalName,
  otherAnimalNameSchema,
  updateDrainCheckRequestSchema,
  type DrainCheck,
} from "./drain-checks";

const speciesId = "0192f1a0-0000-7000-8000-000000000001";
const base = {
  outcome: "empty",
  failureReason: null,
  failureText: null,
  note: null,
  animals: [],
} as const;

function paths(input: unknown): string[] {
  const result = drainCheckContentSchema.safeParse(input);
  return result.success ? [] : result.error.issues.map((issue) => issue.path.join("."));
}

describe("drainCheckContentSchema", () => {
  test("accepts an empty check", () => {
    expect(drainCheckContentSchema.safeParse(base).success).toBe(true);
  });

  test("animals must be non-empty exactly for outcome animals", () => {
    expect(paths({ ...base, outcome: "animals" })).toEqual(["animals"]);
    expect(
      paths({
        ...base,
        animals: [{ kind: "unknown", condition: "alive", count: 1 }],
      }),
    ).toEqual(["animals"]);
  });

  test("failureReason exactly for failed", () => {
    expect(paths({ ...base, outcome: "failed" })).toEqual(["failureReason"]);
    expect(paths({ ...base, failureReason: "traffic" })).toEqual(["failureReason"]);
  });

  test("failureText exactly for other", () => {
    expect(paths({ ...base, outcome: "failed", failureReason: "other" })).toEqual(["failureText"]);
    expect(
      paths({ ...base, outcome: "failed", failureReason: "traffic", failureText: "x" }),
    ).toEqual(["failureText"]);
    expect(
      drainCheckContentSchema.safeParse({
        ...base,
        outcome: "failed",
        failureReason: "other",
        failureText: "  een hek ",
      }).success,
    ).toBe(true);
  });

  test("refuses a duplicate animal", () => {
    const animal = { kind: "species", speciesId, condition: "alive", count: 2 };
    const input = { ...base, outcome: "animals", animals: [animal, { ...animal, count: 3 }] };
    expect(paths(input)).toEqual(["animals"]);
    const other = { kind: "other", otherName: "grote muis", condition: "dead", count: 1 };
    expect(paths({ ...input, animals: [other, other] })).toEqual(["animals"]);
    expect(paths({ ...input, animals: [other, { ...other, condition: "alive" }] })).toEqual([]);
  });
});

describe("other animal name", () => {
  test("normalizes", () => {
    expect(normalizeOtherAnimalName("  Grote  MUIS ")).toBe("grote muis");
  });

  test("refuses @ and 51 characters", () => {
    expect(otherAnimalNameSchema.safeParse("a@b").success).toBe(false);
    expect(otherAnimalNameSchema.safeParse("a".repeat(51)).success).toBe(false);
    expect(otherAnimalNameSchema.safeParse("a".repeat(50)).success).toBe(true);
    expect(otherAnimalNameSchema.safeParse("   ").success).toBe(false);
    expect(otherAnimalNameSchema.parse("  Grote  MUIS ")).toBe("grote muis");
  });
});

describe("drainCheckSchema", () => {
  // The API encodes every answer through its schema: a one-way transform there is a 500.
  test("encodes a check with an animal that is not on the list", () => {
    const check: DrainCheck = {
      id: speciesId,
      drainId: speciesId,
      roundId: null,
      observedAt: "2027-03-01T19:00:00.000Z",
      receivedAt: "2027-03-01T19:00:01.000Z",
      updatedAt: "2027-03-01T19:00:01.000Z",
      changed: false,
      outcome: "animals",
      failureReason: null,
      failureText: null,
      note: null,
      animals: [{ kind: "other", otherName: "grote muis", condition: "dead", count: 1 }],
      location: null,
      mayChangeUntil: "2027-03-02T19:00:01.000Z",
    };
    expect(z.encode(drainCheckSchema, check)).toEqual(check);
  });
});

describe("requests", () => {
  test("update refuses an unknown key and an empty body, accepts a note", () => {
    expect(updateDrainCheckRequestSchema.safeParse({ extra: 1 }).success).toBe(false);
    expect(updateDrainCheckRequestSchema.safeParse({}).success).toBe(false);
    expect(updateDrainCheckRequestSchema.safeParse({ note: "x" }).success).toBe(true);
    expect(updateDrainCheckRequestSchema.safeParse({ note: null }).success).toBe(true);
  });

  test("create needs a UUIDv7 id", () => {
    const body = {
      ...base,
      id: "0192f1a0-0000-7000-8000-000000000009",
      drainId: speciesId,
      roundId: null,
      observedAt: "2027-03-01T19:30:00+01:00",
      location: null,
    };
    expect(createDrainCheckRequestSchema.safeParse(body).success).toBe(true);
    expect(
      createDrainCheckRequestSchema.safeParse({
        ...body,
        id: "0192f1a0-0000-4000-8000-000000000009",
      }).success,
    ).toBe(false);
    expect(createDrainCheckRequestSchema.safeParse({ ...body, extra: 1 }).success).toBe(false);
  });
});
