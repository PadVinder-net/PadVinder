import { expect, test } from "vitest";
import { followLine, transectDrainLists, type LineDrain } from "./transect-drains";

const drain = (id: string, longitude: number, latitude: number): LineDrain => ({
  id,
  municipalId: id,
  street: null,
  houseNumber: null,
  position: { longitude, latitude },
});
const D = 0.0001; // about 11 m of latitude
const west = drain("a", 5.001, 52 + D);
const east = drain("b", 5.003, 52 + D);
const far = drain("c", 5.002, 52 + 20 * D);
const drains = [east, west, far];
const none: [number, number][] = [];
const short: [number, number][] = [
  [5, 52],
  [5.0015, 52],
];
const long: [number, number][] = [
  [5, 52],
  [5.004, 52],
];

test("a drain is added when the line comes near it, and removed when the line leaves it", () => {
  expect(followLine([], drains, none, short)).toEqual(["a"]);
  expect(followLine(["a"], drains, short, long)).toEqual(["a", "b"]);
  expect(followLine(["a", "b"], drains, long, short)).toEqual(["a"]);
});

test("a drain taken off stays off while the line stays near it", () => {
  expect(followLine([], drains, short, long)).toEqual(["b"]);
});

test("a drain moved away by an import stays on the transect, marked, until it is taken off", () => {
  expect(followLine(["c"], drains, short, long)).toEqual(["c", "b"]);
  const lists = transectDrainLists(["c"], drains, long);
  expect(lists.onTransect.map((d) => [d.id, d.alongLine])).toEqual([["c", false]]);
  expect(transectDrainLists([], drains, long).onTransect).toEqual([]);
});

test("starting over removes the drains the line had added, not the marked one", () => {
  expect(followLine(["a", "b", "c"], drains, long, none)).toEqual(["c"]);
});

test("both lists come in walking order", () => {
  const lists = transectDrainLists(["b", "ghost"], drains, long);
  expect(lists.onTransect.map((d) => d.id)).toEqual(["b"]);
  expect(lists.alongNotOn.map((d) => d.id)).toEqual(["a"]);
  expect(transectDrainLists(["b", "a"], drains, long).onTransect.map((d) => d.id)).toEqual([
    "a",
    "b",
  ]);
});
