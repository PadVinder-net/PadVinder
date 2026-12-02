import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { locationIntroShown, markLocationIntroShown } from "./location-intro";

beforeEach(() => {
  localStorage.clear();
});

afterEach(() => {
  vi.restoreAllMocks();
});

test("the intro counts as shown once it is marked", () => {
  expect(locationIntroShown()).toBe(false);
  markLocationIntroShown();
  expect(localStorage.getItem("padvinder.location-intro-shown")).toBe("1");
  expect(locationIntroShown()).toBe(true);
});

test("another value does not count as shown", () => {
  localStorage.setItem("padvinder.location-intro-shown", "yes");
  expect(locationIntroShown()).toBe(false);
});

test("storage that throws reads as not shown, and marking does not throw", () => {
  vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
    throw new Error("blocked");
  });
  vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
    throw new Error("blocked");
  });
  expect(() => markLocationIntroShown()).not.toThrow();
  expect(locationIntroShown()).toBe(false);
});
