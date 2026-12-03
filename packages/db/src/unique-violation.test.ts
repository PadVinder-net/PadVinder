import { expect, test } from "vitest";
import { isUniqueViolation } from "./unique-violation";

const violation = (constraint: string) =>
  Object.assign(new Error("duplicate key"), { code: "23505", constraint });

test("any unique violation counts without a constraint name, also wrapped in a cause", () => {
  expect(isUniqueViolation(violation("a_key"))).toBe(true);
  expect(isUniqueViolation(new Error("query failed", { cause: violation("a_key") }))).toBe(true);
  expect(isUniqueViolation(Object.assign(new Error("x"), { code: "23503" }))).toBe(false);
  expect(isUniqueViolation("23505")).toBe(false);
});

test("with a constraint name only that constraint counts", () => {
  expect(isUniqueViolation(violation("a_key"), "a_key")).toBe(true);
  expect(isUniqueViolation(new Error("wrapped", { cause: violation("a_key") }), "a_key")).toBe(
    true,
  );
  expect(isUniqueViolation(violation("b_key"), "a_key")).toBe(false);
});
