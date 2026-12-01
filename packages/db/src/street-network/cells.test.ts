import { expect, test } from "vitest";
import { cellBounds, cellOf, cellsAround, requestBoxes } from "./cells";

test.each([
  [5.17, 517],
  [5.1699999, 516],
  [-0.005, -1],
])("the cell of longitude %d is %d", (longitude, expected) => {
  expect(cellOf({ longitude, latitude: 0 }).cellX).toBe(expected);
});

test("cellsAround covers 500 m around each drain and nothing twice", () => {
  const around = { longitude: 5.175, latitude: 52.0325 };
  expect(cellsAround([around], 500)).toEqual([
    { cellX: 516, cellY: 5202 },
    { cellX: 517, cellY: 5202 },
    { cellX: 518, cellY: 5202 },
    { cellX: 516, cellY: 5203 },
    { cellX: 517, cellY: 5203 },
    { cellX: 518, cellY: 5203 },
  ]);
  expect(cellsAround([around, around], 500)).toHaveLength(6);
});

test("cellBounds is the cell in degrees", () => {
  expect(cellBounds({ cellX: 517, cellY: 5203 })).toEqual([5.17, 52.03, 5.18, 52.04]);
});

test("requestBoxes groups cells by blocks of four by four", () => {
  const boxes = requestBoxes([
    { cellX: 516, cellY: 5203 },
    { cellX: 515, cellY: 5203 },
    { cellX: 517, cellY: 5203 },
  ]);
  // 515 is in block 128 (512-515), 516 and 517 in block 129 (516-519).
  expect(boxes).toHaveLength(2);
  expect(boxes[0]!.cells).toEqual([{ cellX: 515, cellY: 5203 }]);
  expect(boxes[1]!.cells).toEqual([
    { cellX: 516, cellY: 5203 },
    { cellX: 517, cellY: 5203 },
  ]);
  expect(boxes[1]!.bounds).toEqual([5.16, 52.03, 5.18, 52.04]);
});
