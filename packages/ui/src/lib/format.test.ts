import { expect, test } from "vitest";
import { formatDate, formatDateTime, formatLength, formatTime } from "./format";

test("shows Amsterdam time (CET in March)", () =>
  expect(formatDateTime("2027-03-01T19:30:00.000Z")).toContain("20:30"));
test("shows Amsterdam time (CEST in April)", () =>
  expect(formatDateTime("2027-04-01T19:30:00.000Z")).toContain("21:30"));

test("formatDate shows the Amsterdam day", () =>
  expect(formatDate("2027-01-10T23:30:00.000Z")).toBe("11 januari 2027"));

test("formatDate ignores the machine time zone", () => {
  const before = process.env.TZ;
  process.env.TZ = "America/Los_Angeles";
  try {
    expect(formatDate("2027-01-10T23:30:00.000Z")).toBe("11 januari 2027");
  } finally {
    if (before === undefined) delete process.env.TZ;
    else process.env.TZ = before;
  }
});

test.each([
  [0, "0 m"],
  [849.6, "850 m"],
  [999.4, "999 m"],
  [999.6, "1,0 km"],
  [1100, "1,1 km"],
  [12345, "12,3 km"],
])("formatLength(%d) is %s", (meters, text) => expect(formatLength(meters)).toBe(text));

test("formatTime shows hours and minutes in Amsterdam time", () => {
  expect(formatTime("2027-03-01T19:05:00.000Z")).toBe("20:05");
  expect(formatTime("2027-04-01T07:30:00.000Z")).toBe("09:30");
});
