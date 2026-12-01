// @vitest-environment node
import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import { distanceToLineM, isAlongLine, lineLengthM, locateOnLine } from "./along-line";

type Cases = {
  line: [number, number][];
  drains: { id: string; longitude: number; latitude: number }[];
  expected: { along: string[]; order: string[]; distancesM: Record<string, number> };
};
const cases: Cases = JSON.parse(
  readFileSync(
    new URL("../../../contracts/src/fixtures/along-line-cases.json", import.meta.url),
    "utf8",
  ),
);

test("the shared cases of the server: the same along set, order and distances", () => {
  for (const drain of cases.drains)
    expect(
      Math.abs(distanceToLineM(drain, cases.line) - cases.expected.distancesM[drain.id]!),
    ).toBeLessThan(0.02);
  expect(
    cases.drains
      .filter((d) => isAlongLine(d, cases.line))
      .map((d) => d.id)
      .sort(),
  ).toEqual([...cases.expected.along].sort());
  const order = [...cases.drains]
    .sort(
      (a, b) => locateOnLine(a, cases.line) - locateOnLine(b, cases.line) || (a.id < b.id ? -1 : 1),
    )
    .map((d) => d.id);
  expect(order).toEqual(cases.expected.order);
});

test("a line of one coordinate has nothing along it", () => {
  const point = { longitude: 5.1725, latitude: 52.032 };
  expect(isAlongLine(point, [[5.1725, 52.032]])).toBe(false);
  expect(locateOnLine(point, [[5.1725, 52.032]])).toBe(0);
});

test("lineLengthM measures meters", () => {
  expect(
    lineLengthM([
      [5, 52],
      [5, 52.001],
    ]),
  ).toBeGreaterThan(110);
  expect(
    lineLengthM([
      [5, 52],
      [5, 52.001],
    ]),
  ).toBeLessThan(112);
  expect(lineLengthM([])).toBe(0);
});
