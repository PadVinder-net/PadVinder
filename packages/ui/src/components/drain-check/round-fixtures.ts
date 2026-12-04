import type { RoundDrain } from "@padvinder/contracts";
import type { KnownCheck, RoundRow, RoundSummaryModel } from "../../lib/known-check";

// Made-up data for stories and tests of the round's pieces.
export const roundNow = new Date("2027-03-12T20:30:00+01:00");

function roundDrain(n: number, fields: Partial<RoundDrain> = {}): RoundDrain {
  return {
    id: `01a3f1c0-5a10-7f0${n}-8a0${n}-0a1b2c3d4e0${n}`,
    municipalId: `VBS-00${n}`,
    type: null,
    street: "Esdoornlaan",
    houseNumber: String(10 + 2 * n),
    longitude: 5.17 + n / 1000,
    latitude: 52.03,
    position: n,
    ...fields,
  };
}

export const roundDrains: RoundDrain[] = [
  roundDrain(1),
  roundDrain(2),
  roundDrain(3),
  roundDrain(4),
  roundDrain(5, { position: null, street: "Stationsweg", houseNumber: null }),
];

const speciesId = "01a3f1c0-5a10-7f10-8a10-0a1b2c3d4e10";
export const roundSpeciesNames: Record<string, string> = { [speciesId]: "Gewone pad" };

export function knownCheck(drain: RoundDrain, fields: Partial<KnownCheck> = {}): KnownCheck {
  return {
    id: `c${drain.id.slice(1)}`,
    drainId: drain.id,
    roundId: "01a3f1c0-5a10-7f20-8a20-0a1b2c3d4e20",
    observedAt: "2027-03-12T20:05:00+01:00",
    outcome: "empty",
    failureReason: null,
    failureText: null,
    note: null,
    animals: [],
    mayChangeUntil: "2027-03-13T20:05:00+01:00",
    pending: false,
    ...fields,
  };
}

export const midRoundRows: RoundRow[] = [
  {
    drain: roundDrains[0]!,
    check: knownCheck(roundDrains[0]!, {
      outcome: "animals",
      animals: [
        { kind: "species", speciesId, condition: "alive", count: 2 },
        { kind: "species", speciesId, condition: "dead", count: 1 },
      ],
    }),
  },
  {
    drain: roundDrains[1]!,
    check: knownCheck(roundDrains[1]!, { outcome: "failed", failureReason: "car_on_drain" }),
  },
  { drain: roundDrains[2]!, check: null },
  { drain: roundDrains[3]!, check: null },
  { drain: roundDrains[4]!, check: knownCheck(roundDrains[4]!) },
];

export const midRoundSummary: RoundSummaryModel = {
  animals: 1,
  empty: 1,
  failed: 1,
  notChecked: 2,
  animalTotals: [
    { key: speciesId, kind: "species", speciesId, alive: 2, dead: 1 },
    { key: "other:muis", kind: "other", otherName: "muis", alive: 0, dead: 1 },
  ],
};
