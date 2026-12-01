import { expect, test } from "vitest";
import { mapErrorOutcome } from "./map-error";

test("an error before the style arrived shows the message", () => {
  expect(mapErrorOutcome({ styleArrived: false })).toEqual({
    state: "error",
    showMessage: true,
  });
});

test("an error after the style arrived, such as a failed tile, only sets the state", () => {
  expect(mapErrorOutcome({ styleArrived: true })).toEqual({
    state: "error",
    showMessage: false,
  });
});
