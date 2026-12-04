import type { DrainCheckListItem, DrainCheckStatus, DrainImportRow } from "@padvinder/contracts";
import { mapFixtureDrains } from "../map/fixtures";

// Made-up drains and import rows for stories and tests. The IDs and positions are those of
// `mapFixtureDrains`; the streets are those of the fixture tile.

export type DrainTableRow = {
  id: string;
  municipalId: string;
  street: string | null;
  houseNumber: string | null;
  transectNames: string[];
  checkStatus: DrainCheckStatus;
  seasonCheckCount: number;
};

const streets: Record<string, Omit<DrainTableRow, "id" | "checkStatus" | "seasonCheckCount">> = {
  "drain-noord-1": {
    municipalId: "VBS-001",
    street: "Esdoornlaan",
    houseNumber: "14",
    transectNames: ["Rondje Noord"],
  },
  "drain-noord-2": {
    municipalId: "VBS-002",
    street: "Esdoornlaan",
    houseNumber: null,
    transectNames: ["Rondje Noord"],
  },
  "drain-noord-3": {
    municipalId: "VBS-003",
    street: null,
    houseNumber: null,
    transectNames: ["Rondje Noord"],
  },
  "drain-noord-4": {
    municipalId: "VBS-004",
    street: "Beukenlaan",
    houseNumber: "3",
    transectNames: ["Rondje Noord"],
  },
  "drain-station-1": {
    municipalId: "VBS-005",
    street: "Stationsstraat",
    houseNumber: "8",
    transectNames: ["Stationsroute"],
  },
  "drain-station-2": {
    municipalId: "VBS-006",
    street: "Stationsstraat",
    houseNumber: null,
    transectNames: ["Stationsroute", "Rondje Noord"],
  },
  "drain-loose-1": {
    municipalId: "VBS-010",
    street: "Esdoornlaan",
    houseNumber: "20",
    transectNames: [],
  },
  "drain-loose-2": {
    municipalId: "VBS-011",
    street: "Beukenlaan",
    houseNumber: null,
    transectNames: [],
  },
};

const neverChecked: DrainCheckStatus = {
  status: "due",
  lastCheckedAt: null,
  lastAttempt: null,
  failedThreeTimes: false,
};

/** Seen from `checkFixtureNow`: every drain status, a newer failed attempt and "3x niet gelukt". */
const checks: Record<string, Pick<DrainTableRow, "checkStatus" | "seasonCheckCount">> = {
  "drain-noord-1": {
    checkStatus: {
      status: "recentlyChecked",
      lastCheckedAt: "2027-03-14T20:30:00+01:00",
      lastAttempt: {
        observedAt: "2027-03-14T20:30:00+01:00",
        outcome: "empty",
        failureReason: null,
      },
      failedThreeTimes: false,
    },
    seasonCheckCount: 4,
  },
  "drain-noord-2": {
    checkStatus: {
      status: "canRecheck",
      lastCheckedAt: "2027-03-11T20:15:00+01:00",
      lastAttempt: {
        observedAt: "2027-03-14T20:35:00+01:00",
        outcome: "failed",
        failureReason: "grate_stuck",
      },
      failedThreeTimes: false,
    },
    seasonCheckCount: 2,
  },
  "drain-noord-3": {
    checkStatus: {
      status: "due",
      lastCheckedAt: "2027-03-01T21:00:00+01:00",
      lastAttempt: {
        observedAt: "2027-03-14T20:40:00+01:00",
        outcome: "failed",
        failureReason: "car_on_drain",
      },
      failedThreeTimes: true,
    },
    seasonCheckCount: 1,
  },
  "drain-station-1": {
    checkStatus: {
      status: "recentlyChecked",
      lastCheckedAt: "2027-03-15T20:00:00+01:00",
      lastAttempt: {
        observedAt: "2027-03-15T20:00:00+01:00",
        outcome: "animals",
        failureReason: null,
      },
      failedThreeTimes: false,
    },
    seasonCheckCount: 6,
  },
  "drain-station-2": {
    checkStatus: {
      status: "due",
      lastCheckedAt: "2027-03-05T21:10:00+01:00",
      lastAttempt: {
        observedAt: "2027-03-05T21:10:00+01:00",
        outcome: "empty",
        failureReason: null,
      },
      failedThreeTimes: false,
    },
    seasonCheckCount: 3,
  },
};

/** The same drains as `mapFixtureDrains` (the same IDs), as table rows. */
export const drainTableFixture: DrainTableRow[] = mapFixtureDrains.flatMap((drain) => {
  const row = streets[drain.id];
  const check = checks[drain.id] ?? { checkStatus: neverChecked, seasonCheckCount: 0 };
  return row ? [{ id: drain.id, ...row, ...check }] : [];
});

/** Four checks of one drain, newest first: one changed, one by someone the viewer may not name. */
export const drainChecksFixture: DrainCheckListItem[] = [
  {
    id: "check-4",
    observedAt: "2027-03-14T20:42:00+01:00",
    person: { kind: "named", name: "Sanne Bakker" },
    outcome: "animals",
    failureReason: null,
    failureText: null,
    note: "Rooster zat los, weer goed teruggelegd.",
    changed: true,
    inRound: true,
    animals: [
      {
        kind: "species",
        speciesId: "species-pad",
        name: "gewone pad",
        condition: "alive",
        count: 2,
      },
      {
        kind: "species",
        speciesId: "species-pad",
        name: "gewone pad",
        condition: "dead",
        count: 1,
      },
      { kind: "unknown", speciesId: null, name: "onbekend", condition: "dead", count: 1 },
      { kind: "other", speciesId: null, name: "muis", condition: "dead", count: 1 },
    ],
  },
  {
    id: "check-3",
    observedAt: "2027-03-11T20:15:00+01:00",
    person: { kind: "memberOf", workingGroupName: "Zuid" },
    outcome: "empty",
    failureReason: null,
    failureText: null,
    note: null,
    changed: false,
    inRound: true,
    animals: [],
  },
  {
    id: "check-2",
    observedAt: "2027-03-08T21:05:00+01:00",
    person: { kind: "named", name: "Daan Smit" },
    outcome: "failed",
    failureReason: "other",
    failureText: "Wegwerkzaamheden",
    note: null,
    changed: false,
    inRound: false,
    animals: [],
  },
  {
    id: "check-1",
    observedAt: "2027-03-02T20:50:00+01:00",
    person: { kind: "named", name: "Sanne Bakker" },
    outcome: "failed",
    failureReason: "car_on_drain",
    failureText: null,
    note: null,
    changed: false,
    inRound: true,
    animals: [],
  },
];

const importRow = (row: Partial<DrainImportRow> & Pick<DrainImportRow, "id" | "change">) =>
  ({
    municipalId: row.id,
    typeFrom: null,
    typeTo: null,
    typeChanged: false,
    movedM: null,
    street: "Esdoornlaan",
    houseNumber: null,
    farFromStreet: false,
    noLongerAlong: [],
    ...row,
  }) satisfies DrainImportRow;

/** One row of every change kind. */
export const drainImportRowsFixture: DrainImportRow[] = [
  importRow({ id: "import-new-1", change: "new", houseNumber: "14" }),
  importRow({ id: "import-new-2", change: "new", street: null, farFromStreet: true }),
  importRow({
    id: "import-changed-1",
    change: "changed",
    typeChanged: true,
    typeFrom: "kolk 300x500",
    typeTo: "kolk rond",
    movedM: 4.2,
  }),
  importRow({ id: "import-changed-2", change: "changed", movedM: 12 }),
  importRow({ id: "import-unchanged-1", change: "unchanged" }),
  importRow({ id: "import-missing-1", change: "missing", street: "Beukenlaan" }),
];
