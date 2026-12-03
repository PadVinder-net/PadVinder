import { expect, test } from "vitest";
import { amsterdamDate, amsterdamDaysBetween, seasonBounds, seasonOf } from "./seasons";

test("amsterdamDate uses the Amsterdam calendar day", () => {
  expect(amsterdamDate(new Date("2026-12-31T23:30:00Z"))).toBe("2027-01-01");
  expect(amsterdamDate(new Date("2027-07-01T21:59:00Z"))).toBe("2027-07-01");
  expect(amsterdamDate(new Date("2027-07-01T22:00:00Z"))).toBe("2027-07-02");
});

test("seasonOf turns at 1 November 00:00 in Amsterdam", () => {
  expect(seasonOf(new Date("2026-10-31T22:59:59Z"))).toBe(2026); // 23:59:59 CET
  expect(seasonOf(new Date("2026-10-31T23:00:00Z"))).toBe(2027); // 00:00 CET
  expect(seasonOf(new Date("2027-03-15T12:00:00Z"))).toBe(2027);
  expect(seasonOf(new Date("2027-10-31T22:59:59Z"))).toBe(2027);
});

test("seasonBounds(2027) is 1 Nov 2026 to 1 Nov 2027, Amsterdam midnight", () =>
  expect(seasonBounds(2027)).toEqual({
    start: new Date("2026-10-31T23:00:00Z"),
    end: new Date("2027-10-31T23:00:00Z"),
  }));

test("seasonBounds agrees with seasonOf at both edges", () => {
  const { start, end } = seasonBounds(2028);
  expect(seasonOf(start)).toBe(2028);
  expect(seasonOf(new Date(start.getTime() - 1))).toBe(2027);
  expect(seasonOf(end)).toBe(2029);
  expect(seasonOf(new Date(end.getTime() - 1))).toBe(2028);
});

test("amsterdamDaysBetween counts calendar days, also across the change to winter time", () => {
  expect(
    amsterdamDaysBetween(new Date("2026-10-24T21:59:00Z"), new Date("2026-10-25T23:01:00Z")),
  ).toBe(2); // 23:59 CEST to 00:01 CET
  expect(
    amsterdamDaysBetween(new Date("2027-03-10T22:59:00Z"), new Date("2027-03-10T23:00:00Z")),
  ).toBe(1);
});

test("amsterdamDaysBetween is 0 within one Amsterdam day", () =>
  expect(
    amsterdamDaysBetween(new Date("2027-03-10T23:00:00Z"), new Date("2027-03-11T22:59:00Z")),
  ).toBe(0));
