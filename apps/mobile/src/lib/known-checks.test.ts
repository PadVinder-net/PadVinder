import { expect, test } from "vitest";
import { changeCheckItem, createCheckItem, removeCheckItem } from "./field-queue/field-writes";
import type { FieldQueueItem } from "./field-queue/queue-item";
import { serverCheck } from "./check-fixtures";
import { knownChecks } from "./known-checks";

const NOW = new Date("2027-04-01T20:30:00.000Z");
const OBSERVED = "2027-04-01T20:00:00.000Z";

test("a queued create is added as pending, changeable for 24 hours", () => {
  const item = createCheckItem(
    "a1",
    {
      id: "c2",
      drainId: "d2",
      roundId: "r1",
      observedAt: OBSERVED,
      location: null,
      outcome: "empty",
      failureReason: null,
      failureText: null,
      note: null,
      animals: [],
    },
    { checkId: "c2", drainId: "d2", municipalId: "0002", roundId: "r1", outcome: "empty" },
  );
  const [check] = knownChecks([], [item], NOW);
  expect(check).toMatchObject({
    id: "c2",
    drainId: "d2",
    outcome: "empty",
    pending: true,
    mayChangeUntil: "2027-04-02T20:00:00.000Z",
  });
});

test("a change merges only the fields it carries; null empties one", () => {
  const item = changeCheckItem("a1", "c1", { note: null, outcome: "empty", animals: [] }, {});
  const [check] = knownChecks([serverCheck()], [item], NOW);
  expect(check).toMatchObject({ outcome: "empty", note: null, animals: [], pending: true });
  expect(check?.drainId).toBe("d1");
});

test("a removal drops the check", () => {
  const items = [removeCheckItem("a1", "c1", {})];
  expect(knownChecks([serverCheck()], items, NOW)).toEqual([]);
});

test("items apply in queue order: create, change, then remove", () => {
  const create = createCheckItem(
    "a1",
    {
      id: "c2",
      drainId: "d2",
      roundId: null,
      observedAt: OBSERVED,
      location: null,
      outcome: "empty",
      failureReason: null,
      failureText: null,
      note: null,
      animals: [],
    },
    {},
  );
  const change = changeCheckItem("a1", "c2", { note: "x" }, {});
  expect(knownChecks([], [create, change], NOW)[0]?.note).toBe("x");
  expect(knownChecks([], [create, change, removeCheckItem("a1", "c2", {})], NOW)).toEqual([]);
});

test("refused items and changes of unknown checks are left out", () => {
  const refused: FieldQueueItem = {
    ...removeCheckItem("a1", "c1", {}),
    state: "refused",
    refusal: { status: 403, code: "not_allowed" },
  };
  const stray = changeCheckItem("a1", "nope", { note: "x" }, {});
  expect(knownChecks([serverCheck()], [refused, stray], NOW)).toEqual([
    expect.objectContaining({ id: "c1", pending: false }),
  ]);
});
