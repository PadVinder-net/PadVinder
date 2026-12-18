import { expect, test } from "vitest";
import { parseLoadTestArgs, UsageError } from "./args.ts";

const noTempDir = () => "/tmp/load-test-out";

test("production is refused", () => {
  expect(() => parseLoadTestArgs(["--environment", "production"], noTempDir)).toThrow(UsageError);
  expect(() => parseLoadTestArgs(["--environment", "production"], noTempDir)).toThrow(
    /--environment must be staging/,
  );
});

test("a missing environment is refused", () => {
  expect(() => parseLoadTestArgs([], noTempDir)).toThrow(UsageError);
});

test("defaults match the spec", () => {
  expect(parseLoadTestArgs(["--environment", "staging"], noTempDir)).toEqual({
    environment: "staging",
    users: 100,
    steps: [10, 25, 50, 100],
    checkIntervalS: 10,
    stepMinutes: 3,
    out: "/tmp/load-test-out",
    criteria: { writeP95Ms: 1000, mapP95Ms: 2000, maxMs: 5000 },
  });
});

test("without --out a new temp directory is made", () => {
  let made = 0;
  const args = parseLoadTestArgs(["--environment", "staging"], () => {
    made += 1;
    return "/tmp/made";
  });
  expect(args.out).toBe("/tmp/made");
  expect(made).toBe(1);
});

test("options override the defaults", () => {
  expect(
    parseLoadTestArgs(
      [
        "--environment",
        "staging",
        "--users",
        "2",
        "--steps",
        "1,2",
        "--check-interval-s",
        "1",
        "--step-minutes",
        "1",
        "--out",
        "/tmp/x",
        "--write-p95-ms",
        "500",
        "--map-p95-ms",
        "800",
        "--max-ms",
        "3000",
      ],
      () => {
        throw new Error("no temp directory expected");
      },
    ),
  ).toEqual({
    environment: "staging",
    users: 2,
    steps: [1, 2],
    checkIntervalS: 1,
    stepMinutes: 1,
    out: "/tmp/x",
    criteria: { writeP95Ms: 500, mapP95Ms: 800, maxMs: 3000 },
  });
});

test("a step above --users is refused", () => {
  expect(() =>
    parseLoadTestArgs(["--environment", "staging", "--users", "20", "--steps", "10,25"], noTempDir),
  ).toThrow(/--steps.*--users/);
});

test("a last step below --users is refused", () => {
  expect(() =>
    parseLoadTestArgs(["--environment", "staging", "--users", "30", "--steps", "10,25"], noTempDir),
  ).toThrow(/last of --steps must equal --users/);
});

test.each([
  ["--users", "0"],
  ["--users", "ten"],
  ["--steps", "10,,25"],
  ["--steps", "25,10"],
  ["--check-interval-s", "0"],
  ["--check-interval-s", "1.5"],
  ["--step-minutes", "1.5"],
  ["--max-ms", "0"],
])("%s %s is refused", (option, value) => {
  expect(() => parseLoadTestArgs(["--environment", "staging", option, value], noTempDir)).toThrow(
    UsageError,
  );
});

test("an unknown option is refused", () => {
  expect(() => parseLoadTestArgs(["--environment", "staging", "--fast"], noTempDir)).toThrow(
    UsageError,
  );
});

test("the -- that pnpm passes on is skipped", () => {
  expect(parseLoadTestArgs(["--", "--environment", "staging"], noTempDir).environment).toBe(
    "staging",
  );
});
