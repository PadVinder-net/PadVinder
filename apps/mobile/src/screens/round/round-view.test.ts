import type { CreateDrainCheckRequest, RoundDetail, RoundDrain } from "@padvinder/contracts";
import { expect, test } from "vitest";
import {
  createCheckItem,
  changeCheckItem,
  removeCheckItem,
} from "../../lib/field-queue/field-writes";
import type { FieldQueueItem } from "../../lib/field-queue/queue-item";
import { serverCheck } from "../../lib/check-fixtures";
import { roundView } from "./round-view";

const NOW = new Date("2027-04-01T20:30:00.000Z");

function drain(n: number, position: number | null): RoundDrain {
  return {
    id: `d${n}`,
    municipalId: `000${n}`,
    type: "kolk rond",
    street: "Straat",
    houseNumber: null,
    longitude: 6.9,
    latitude: 52.2,
    position,
  };
}

function detail(over: Partial<RoundDetail> = {}): RoundDetail {
  return {
    round: {
      id: "r1",
      organizationId: "o1",
      transectId: "t1",
      startedAt: "2027-04-01T19:00:00.000Z",
      endedAt: null,
      endedBy: null,
      lastActivityAt: "2027-04-01T20:00:00.000Z",
    },
    transect: {
      id: "t1",
      name: "Route",
      color: "#f00",
      lengthM: 900,
      line: { type: "LineString", coordinates: [] },
    },
    drains: [drain(1, 1), drain(2, 2), drain(3, 3)],
    checks: [],
    extraDrains: [],
    ...over,
  } as RoundDetail;
}

function create(drainId: string, over: Partial<CreateDrainCheckRequest> = {}): FieldQueueItem {
  const body: CreateDrainCheckRequest = {
    id: `q-${drainId}`,
    drainId,
    roundId: "r1",
    observedAt: "2027-04-01T20:10:00.000Z",
    location: null,
    outcome: "empty",
    failureReason: null,
    failureText: null,
    note: null,
    animals: [],
    ...over,
  };
  return createCheckItem("a1", body, {
    checkId: body.id,
    drainId,
    municipalId: drainId.replace("d", "000"),
    roundId: "r1",
    outcome: body.outcome,
  });
}

test("roundView overlays queued checks on the server's", () => {
  const view = roundView(detail({ checks: [serverCheck({ drainId: "d1" })] }), [create("d2")], NOW);
  expect(view.checkedCount).toBe(2);
  expect(view.total).toBe(3);
  expect(view.rows.map((row) => row.check?.id ?? null)).toEqual(["c1", "q-d2", null]);
  expect(view.summary.empty).toBe(1);
});

test("a queued change and a queued removal win over the server's check", () => {
  const checks = [
    serverCheck({ id: "c1", drainId: "d1" }),
    serverCheck({ id: "c2", drainId: "d2", outcome: "empty", animals: [] }),
  ];
  const view = roundView(
    detail({ checks }),
    [
      changeCheckItem("a1", "c1", { outcome: "empty", animals: [] }, {}),
      removeCheckItem("a1", "c2", {}),
    ],
    NOW,
  );
  expect(view.rows[0]?.check?.outcome).toBe("empty");
  expect(view.rows[1]?.check).toBeNull();
  expect(view.checkedCount).toBe(1);
});

test("an extra drain checked in the round goes to the end and not into n van m", () => {
  const extra = drain(9, null);
  const view = roundView(
    detail({ extraDrains: [extra], checks: [serverCheck({ id: "c9", drainId: "d9" })] }),
    [create("d1")],
    NOW,
  );
  expect(view.rows.map((row) => row.drain.id)).toEqual(["d1", "d2", "d3", "d9"]);
  expect(view.checkedCount).toBe(1);
  expect(view.total).toBe(3);
  expect(view.summary.animals).toBe(1);
});

test("a queued check on an unknown drain is added from its item's subject", () => {
  const view = roundView(detail(), [create("d7")], NOW);
  const last = view.rows.at(-1);
  expect(last?.drain).toMatchObject({
    id: "d7",
    municipalId: "0007",
    street: null,
    position: null,
  });
  expect(last?.check?.id).toBe("q-d7");
  expect(view.total).toBe(3);
});

test("the next drain is the first in walking order without a check", () => {
  const view = roundView(detail(), [create("d1"), create("d3")], NOW);
  expect(view.nextDrainId).toBe("d2");
  expect(
    roundView(detail(), [create("d1"), create("d2"), create("d3")], NOW).nextDrainId,
  ).toBeNull();
});

test("the summary counts outcomes, unchecked route drains and animals per species and condition", () => {
  const sp = "11111111-1111-4111-8111-111111111111";
  const view = roundView(
    detail({
      checks: [
        serverCheck({
          id: "c1",
          drainId: "d1",
          animals: [
            { kind: "species", speciesId: sp, condition: "alive", count: 2 },
            { kind: "species", speciesId: sp, condition: "dead", count: 1 },
            { kind: "other", otherName: "muis", condition: "dead", count: 1 },
          ],
        }),
      ],
    }),
    [
      create("d2", {
        outcome: "animals",
        animals: [{ kind: "species", speciesId: sp, condition: "alive", count: 3 }],
      }),
      create("d3", { outcome: "failed", failureReason: "traffic" }),
    ],
    NOW,
  );
  expect(view.summary).toMatchObject({ animals: 2, empty: 0, failed: 1, notChecked: 0 });
  expect(view.summary.animalTotals).toEqual(
    expect.arrayContaining([
      { key: `species:${sp}`, kind: "species", speciesId: sp, alive: 5, dead: 1 },
      { key: "other:muis", kind: "other", otherName: "muis", alive: 0, dead: 1 },
    ]),
  );
  expect(roundView(detail(), [], NOW).summary.notChecked).toBe(3);
});

test("refused items are not shown as checks", () => {
  const refused: FieldQueueItem = {
    ...create("d1"),
    state: "refused",
    refusal: { status: 409, code: "round_unknown" },
  };
  const view = roundView(detail(), [refused], NOW);
  expect(view.checkedCount).toBe(0);
  expect(view.rows).toHaveLength(3);
});

test("a queued change of only the note keeps the outcome and animals", () => {
  const view = roundView(
    detail({ checks: [serverCheck({ drainId: "d1" })] }),
    [changeCheckItem("a1", "c1", { note: "nieuw" }, {})],
    NOW,
  );
  expect(view.rows[0]?.check).toMatchObject({
    note: "nieuw",
    outcome: "animals",
    animals: [{ kind: "unknown", condition: "alive", count: 2 }],
  });
  expect(view.summary.animalTotals).toEqual([
    { key: "unknown", kind: "unknown", alive: 2, dead: 0 },
  ]);
});

test("a queued create on a drain that already has a server check wins as the newer one", () => {
  const view = roundView(
    detail({ checks: [serverCheck({ id: "c1", drainId: "d1" })] }),
    [create("d1")],
    NOW,
  );
  expect(view.rows).toHaveLength(3);
  expect(view.rows[0]?.check?.id).toBe("q-d1");
  expect(view.checkedCount).toBe(1);
  expect(view.summary).toMatchObject({ animals: 0, empty: 1, failed: 0 });
});
