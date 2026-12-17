import { expect, test } from "vitest";
import { parseLoadTestArgs } from "./args.ts";
import { checkDelaysMs, eveningStartOffsetsMs, phasePlan } from "./phases.ts";

const args = parseLoadTestArgs(["--environment", "staging", "--out", "/tmp/x"]);

test("the plan holds the five phases in order, with a ramp step per step size", () => {
  expect(phasePlan(args)).toEqual([
    { phase: "0 baseline", durationMs: 180_000 },
    { phase: "1 ramp 10 users", users: 10, durationMs: 180_000 },
    { phase: "1 ramp 25 users", users: 25, durationMs: 180_000 },
    { phase: "1 ramp 50 users", users: 50, durationMs: 180_000 },
    { phase: "1 ramp 100 users", users: 100, durationMs: 180_000 },
    { phase: "2 evening start", users: 100, durationMs: 120_000 },
    { phase: "3 rounds", users: 100 },
    { phase: "4 cool-down", durationMs: 180_000 },
  ]);
});

test("--step-minutes sets the length of each ramp step", () => {
  const small = parseLoadTestArgs([
    "--environment",
    "staging",
    "--out",
    "/tmp/x",
    "--users",
    "2",
    "--steps",
    "1,2",
    "--step-minutes",
    "1",
  ]);
  expect(phasePlan(small).filter((p) => p.phase.startsWith("1 "))).toEqual([
    { phase: "1 ramp 1 users", users: 1, durationMs: 60_000 },
    { phase: "1 ramp 2 users", users: 2, durationMs: 60_000 },
  ]);
});

test("the evening start spreads users evenly over 2 minutes", () => {
  expect(eveningStartOffsetsMs(4)).toEqual([0, 30_000, 60_000, 90_000]);
  const offsets = eveningStartOffsetsMs(100);
  expect(offsets).toHaveLength(100);
  expect(Math.max(...offsets)).toBeLessThan(120_000);
});

test("a round has 12 checks, the interval apart without jitter", () => {
  expect(checkDelaysMs(10, () => 0.5)).toEqual(Array(12).fill(10_000));
});

test("jitter stays within 3 s either way", () => {
  expect(checkDelaysMs(10, () => 0)).toEqual(Array(12).fill(7_000));
  const high = checkDelaysMs(10, () => 0.999_999);
  for (const delay of high) {
    expect(delay).toBeLessThan(13_000);
    expect(delay).toBeGreaterThan(12_999);
  }
});

test("a delay is never negative with a short interval", () => {
  expect(checkDelaysMs(1, () => 0)).toEqual(Array(12).fill(0));
});
