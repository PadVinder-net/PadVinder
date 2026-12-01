import { expect, test } from "vitest";
import { drainImportRowsQuerySchema } from "./drain-imports";

test("the rows query defaults to all", () => {
  expect(drainImportRowsQuerySchema.parse({})).toEqual({ filter: "all" });
});

test("the rows query refuses an unknown key", () => {
  expect(drainImportRowsQuerySchema.safeParse({ page: 2 }).success).toBe(false);
});
