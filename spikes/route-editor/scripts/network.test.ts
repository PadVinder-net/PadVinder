import assert from "node:assert/strict";
import { test } from "node:test";
import type { OverpassElement } from "./network.ts";
import {
  bboxAround,
  cutWaysAtSharedNodes,
  densify,
  distanceMeters,
  isWalkable,
  waysWithin,
} from "./network.ts";

const node = (id: number, lon: number, lat: number): OverpassElement => ({
  type: "node",
  id,
  lon,
  lat,
});
const way = (
  id: number,
  nodes: number[],
  tags: Record<string, string> = { highway: "residential" },
): OverpassElement => ({ type: "way", id, nodes, tags });

test("two ways crossing at a shared node become four segments that share that coordinate exactly", () => {
  const elements = [
    node(1, 6.0, 52.0),
    node(2, 6.001, 52.0),
    node(3, 6.002, 52.0),
    node(4, 6.001, 51.999),
    node(5, 6.001, 52.001),
    way(10, [1, 2, 3]),
    way(11, [4, 2, 5]),
  ];
  const network = cutWaysAtSharedNodes(elements);
  assert.equal(network.features.length, 4);
  const touching = network.features.filter((f) =>
    f.geometry.coordinates.some((c) => c[0] === 6.001 && c[1] === 52.0),
  );
  assert.equal(touching.length, 4);
});

test("a way that ends on another way's middle node splits the other way there", () => {
  const elements = [
    node(1, 6.0, 52.0),
    node(2, 6.001, 52.0),
    node(3, 6.002, 52.0),
    node(4, 6.001, 51.999),
    way(10, [1, 2, 3]),
    way(11, [4, 2]),
  ];
  const network = cutWaysAtSharedNodes(elements);
  assert.equal(network.features.length, 3);
  assert.equal(network.features.filter((f) => f.properties.wayId === 10).length, 2);
});

test("a way that loops back to its own node is split there", () => {
  const elements = [
    node(1, 6.0, 52.0),
    node(2, 6.001, 52.0),
    node(3, 6.002, 52.0),
    node(4, 6.002, 52.001),
    node(5, 6.001, 52.001),
    way(10, [1, 2, 3, 4, 5, 2]),
  ];
  const network = cutWaysAtSharedNodes(elements);
  assert.equal(network.features.length, 2);
});

test("isWalkable: residential yes; motorway, trunk_link no; motorroad=yes no; foot=no no; access=private no; access=private with foot=yes yes", () => {
  assert.equal(isWalkable({ highway: "residential" }), true);
  assert.equal(isWalkable({ highway: "motorway" }), false);
  assert.equal(isWalkable({ highway: "trunk_link" }), false);
  assert.equal(isWalkable({ highway: "primary", motorroad: "yes" }), false);
  assert.equal(isWalkable({ highway: "cycleway", foot: "no" }), false);
  assert.equal(isWalkable({ highway: "service", access: "private" }), false);
  assert.equal(isWalkable({ highway: "service", access: "no" }), false);
  assert.equal(isWalkable({ highway: "service", access: "private", foot: "yes" }), true);
});

test("densify keeps every original coordinate and leaves no gap above 10 m", () => {
  const network = cutWaysAtSharedNodes([
    node(1, 6.0, 52.0),
    node(2, 6.003, 52.0),
    node(3, 6.003, 52.0001),
    way(10, [1, 2, 3]),
  ]);
  const dense = densify(network, 10);
  const coordinates = dense.features[0]!.geometry.coordinates;
  for (const original of network.features[0]!.geometry.coordinates) {
    assert.ok(coordinates.some((c) => c[0] === original[0] && c[1] === original[1]));
  }
  for (let i = 1; i < coordinates.length; i++) {
    assert.ok(distanceMeters(coordinates[i - 1]!, coordinates[i]!) <= 10.001);
  }
  assert.ok(coordinates.length > 20);
});

test("waysWithin keeps a way with one node inside the box whole", () => {
  const elements = [
    node(1, 6.0, 52.0),
    node(2, 6.01, 52.0),
    node(3, 6.02, 52.0),
    node(4, 7.0, 53.0),
    node(5, 7.01, 53.0),
    way(10, [1, 2, 3]),
    way(11, [4, 5]),
  ];
  const within = waysWithin(elements, bboxAround([6.0, 52.0], 100));
  const ways = within.filter((e) => e.type === "way");
  assert.deepEqual(
    ways.map((w) => w.id),
    [10],
  );
  assert.equal(within.filter((e) => e.type === "node").length, 3);
});
