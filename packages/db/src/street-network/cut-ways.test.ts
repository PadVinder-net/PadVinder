import { expect, test } from "vitest";
import { cutWays, reassembleWays } from "./cut-ways";
import type { OsmWay } from "./overpass";

const node = (id: number, longitude: number, latitude: number) => ({ id, longitude, latitude });
const way = (id: number, nodes: OsmWay["nodes"]): OsmWay => ({
  id,
  highway: "residential",
  name: `Straat ${id}`,
  nodes,
});

test("two ways crossing at a shared node become four segments sharing that coordinate", () => {
  const a = way(1, [node(1, 5, 52), node(2, 5.001, 52), node(3, 5.002, 52)]);
  const b = way(2, [node(4, 5.001, 51.999), node(2, 5.001, 52), node(5, 5.001, 52.001)]);
  const drafts = cutWays([a, b], new Set());
  expect(drafts).toHaveLength(4);
  expect(drafts.map((d) => [d.osmWayId, d.segmentIndex])).toEqual([
    [1, 0],
    [1, 1],
    [2, 0],
    [2, 1],
  ]);
  const endsAtCrossing = drafts.filter((d) => d.nodeIds.includes(2));
  for (const draft of endsAtCrossing) {
    expect(draft.coordinates.some((c) => c[0] === 5.001 && c[1] === 52)).toBe(true);
  }
});

test("a way ending on another's middle node cuts the other there", () => {
  const a = way(1, [node(1, 5, 52), node(2, 5.001, 52), node(3, 5.002, 52)]);
  const b = way(2, [node(2, 5.001, 52), node(4, 5.001, 52.001)]);
  const drafts = cutWays([a, b], new Set());
  expect(drafts.filter((d) => d.osmWayId === 1)).toHaveLength(2);
  expect(drafts.filter((d) => d.osmWayId === 2)).toHaveLength(1);
});

test("a way through its own node twice is cut there", () => {
  const loop = way(1, [
    node(1, 5, 52),
    node(2, 5.001, 52),
    node(3, 5.001, 52.001),
    node(2, 5.001, 52),
    node(4, 5.002, 52),
  ]);
  const drafts = cutWays([loop], new Set());
  expect(drafts.map((d) => d.nodeIds)).toEqual([
    [1, 2],
    [2, 3, 2],
    [2, 4],
  ]);
});

test("a kept cut node cuts the way although no other way in the input uses it", () => {
  const a = way(1, [node(1, 5, 52), node(2, 5.001, 52), node(3, 5.002, 52)]);
  expect(cutWays([a], new Set())).toHaveLength(1);
  expect(cutWays([a], new Set([2]))).toHaveLength(2);
});

test("reassembleWays gives back the way that cutWays cut", () => {
  const a = way(1, [node(1, 5, 52), node(2, 5.001, 52), node(3, 5.002, 52), node(6, 5.003, 52)]);
  const b = way(2, [node(4, 5.001, 51.999), node(2, 5.001, 52), node(5, 5.001, 52.001)]);
  const drafts = cutWays([a, b], new Set([3]));
  const back = reassembleWays([...drafts].reverse());
  expect(back.find((w) => w.id === 1)).toEqual(a);
  expect(back.find((w) => w.id === 2)).toEqual(b);
});
