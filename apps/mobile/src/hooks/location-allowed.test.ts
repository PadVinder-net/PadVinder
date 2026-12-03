import { afterEach, beforeEach, expect, test, vi } from "vitest";
import {
  forgetLocationAllowed,
  LOCATION_ALLOWED_KEY,
  locationAllowed,
  markLocationAllowed,
} from "./location-allowed";

beforeEach(() => {
  localStorage.clear();
});

afterEach(() => {
  vi.restoreAllMocks();
});

test("location counts as allowed once marked, and not after forgetting", () => {
  expect(locationAllowed()).toBe(false);
  markLocationAllowed();
  expect(localStorage.getItem(LOCATION_ALLOWED_KEY)).toBe("1");
  expect(locationAllowed()).toBe(true);
  forgetLocationAllowed();
  expect(locationAllowed()).toBe(false);
});

test("another value does not count as allowed", () => {
  localStorage.setItem(LOCATION_ALLOWED_KEY, "yes");
  expect(locationAllowed()).toBe(false);
});

test("storage that throws reads as not allowed, and marking and forgetting do not throw", () => {
  for (const method of ["getItem", "setItem", "removeItem"] as const) {
    vi.spyOn(Storage.prototype, method).mockImplementation(() => {
      throw new Error("blocked");
    });
  }
  expect(() => markLocationAllowed()).not.toThrow();
  expect(() => forgetLocationAllowed()).not.toThrow();
  expect(locationAllowed()).toBe(false);
});
