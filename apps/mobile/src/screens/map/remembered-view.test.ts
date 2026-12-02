import type { MapBounds } from "@padvinder/ui/map";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import {
  forgetRememberedViews,
  readRememberedView,
  widenBounds,
  writeRememberedView,
} from "./remembered-view";

const bounds: MapBounds = [5.17, 52.03, 5.18, 52.034];
const near = { longitude: 5.171, latitude: 52.031, zoom: 16 };

beforeEach(() => localStorage.clear());
afterEach(() => vi.restoreAllMocks());

test("a remembered view within 5 km of the drains is used; one farther away is not", () => {
  writeRememberedView("u1", near);
  expect(readRememberedView("u1", bounds)).toEqual(near);
  // about 4 km east of the bounds is inside, 7 km is not
  writeRememberedView("u1", { ...near, longitude: 5.18 + 0.06 });
  expect(readRememberedView("u1", bounds)).not.toBeNull();
  writeRememberedView("u1", { ...near, longitude: 5.18 + 0.12 });
  expect(readRememberedView("u1", bounds)).toBeNull();
  writeRememberedView("u1", { ...near, latitude: 52.034 + 0.06 });
  expect(readRememberedView("u1", bounds)).toBeNull();
});

test("views are per account", () => {
  writeRememberedView("u1", near);
  expect(readRememberedView("u2", bounds)).toBeNull();
});

test("a broken or missing value reads as nothing", () => {
  expect(readRememberedView("u1", bounds)).toBeNull();
  for (const value of [
    "{",
    "null",
    "[]",
    '{"longitude":5.17}',
    '{"longitude":"a","latitude":1,"zoom":2}',
  ]) {
    localStorage.setItem("padvinder.map-view.u1", value);
    expect(readRememberedView("u1", bounds)).toBeNull();
  }
});

test("storage that throws reads as nothing and writes nothing", () => {
  const boom = () => {
    throw new Error("blocked");
  };
  vi.spyOn(Storage.prototype, "getItem").mockImplementation(boom);
  vi.spyOn(Storage.prototype, "setItem").mockImplementation(boom);
  vi.spyOn(Storage.prototype, "removeItem").mockImplementation(boom);
  vi.spyOn(Storage.prototype, "key").mockImplementation(boom);
  expect(readRememberedView("u1", bounds)).toBeNull();
  expect(() => writeRememberedView("u1", near)).not.toThrow();
  expect(() => forgetRememberedViews()).not.toThrow();
  vi.restoreAllMocks();
  expect(localStorage.length).toBe(0);
});

test("forgetRememberedViews removes every account's view and nothing else", () => {
  writeRememberedView("u1", near);
  writeRememberedView("u2", near);
  localStorage.setItem("other", "x");
  forgetRememberedViews();
  expect(localStorage.length).toBe(1);
  expect(localStorage.getItem("other")).toBe("x");
});

test("widenBounds widens by meters, longitude by the middle latitude", () => {
  const [w, s, e, n] = widenBounds([5, 52, 6, 53], 5_000);
  expect(s).toBeCloseTo(52 - 5000 / 111_195, 6);
  expect(n).toBeCloseTo(53 + 5000 / 111_195, 6);
  expect(5 - w).toBeCloseTo(5000 / 111_195 / Math.cos((52.5 * Math.PI) / 180), 6);
  expect(e - 6).toBeCloseTo(5 - w, 9);
});
