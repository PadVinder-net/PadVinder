import type { TransectRoundListItem, TransectSummary } from "@padvinder/contracts";
import type { LineDrain } from "../../lib/transect-drains";
import { mapFixtureEditorDrains } from "../map/fixtures";

// Made-up transects and drains for stories and tests, their statuses seen from `checkFixtureNow`. The IDs and positions are those of the map
// fixtures; the streets are those of the fixture tile.

export const transectSummariesFixture: TransectSummary[] = [
  {
    id: "transect-noord",
    name: "Rondje Noord",
    kind: "drain",
    color: "#1e88e5",
    active: true,
    workingGroup: { id: "wg-noord", name: "Noord" },
    drainCount: 8,
    lengthM: 1100,
    checkStatus: { status: "recentlyChecked", decidingAttemptAt: "2027-03-14T20:00:00.000Z" },
    runningRounds: [],
  },
  {
    id: "transect-station",
    name: "Stationsroute",
    kind: "drain",
    color: "#8e24aa",
    active: false,
    workingGroup: { id: "wg-zuid", name: "Zuid" },
    drainCount: 1,
    lengthM: 650,
    checkStatus: { status: "canRecheck", decidingAttemptAt: "2027-03-11T19:30:00.000Z" },
    runningRounds: [],
  },
  {
    id: "transect-wandel",
    name: "Wandelpad langs de vaart",
    kind: "regular",
    color: "#43a047",
    active: true,
    workingGroup: { id: "wg-noord", name: "Noord" },
    drainCount: 0,
    lengthM: 2000,
    checkStatus: { status: "due", decidingAttemptAt: null },
    runningRounds: [],
  },
  {
    id: "transect-zuid",
    name: "Zuidroute",
    kind: "drain",
    color: "#f4511e",
    active: true,
    workingGroup: { id: "wg-zuid", name: "Zuid" },
    drainCount: 5,
    lengthM: 900,
    checkStatus: { status: "beingWalked", decidingAttemptAt: null },
    runningRounds: [
      {
        id: "round-zuid-1",
        startedAt: "2027-03-15T19:45:00.000Z",
        isOwn: false,
        person: { kind: "memberOf", workingGroupName: "Zuid" },
      },
      {
        id: "round-zuid-2",
        startedAt: "2027-03-15T20:05:00.000Z",
        isOwn: false,
        person: { kind: "named", name: "Sanne Bakker" },
      },
    ],
  },
  {
    id: "transect-beuken",
    name: "Beukenroute",
    kind: "drain",
    color: "#6d4c41",
    active: true,
    workingGroup: { id: "wg-noord", name: "Noord" },
    drainCount: 3,
    lengthM: 1400,
    checkStatus: { status: "due", decidingAttemptAt: null },
    runningRounds: [],
  },
];

const streets: Record<string, Pick<LineDrain, "municipalId" | "street" | "houseNumber">> = {
  "drain-noord-1": { municipalId: "VBS-001", street: "Esdoornlaan", houseNumber: "14" },
  "drain-noord-2": { municipalId: "VBS-002", street: "Esdoornlaan", houseNumber: null },
  "drain-noord-3": { municipalId: "VBS-003", street: null, houseNumber: null },
  "drain-noord-4": { municipalId: "VBS-004", street: "Beukenlaan", houseNumber: "3" },
  "drain-loose-1": { municipalId: "VBS-010", street: "Esdoornlaan", houseNumber: "20" },
  "drain-loose-2": { municipalId: "VBS-011", street: "Beukenlaan", houseNumber: null },
};

/** The drains of the editor fixture that have a street text, as `LineDrain`s. */
export const lineDrainsFixture: LineDrain[] = mapFixtureEditorDrains.flatMap((drain) => {
  const street = streets[drain.id];
  return street ? [{ id: drain.id, position: drain.position, ...street }] : [];
});

/** A route's rounds, newest first: one running, one stopped, one closed by the system, one by a deleted account. */
export const transectRoundsFixture: TransectRoundListItem[] = [
  {
    id: "round-4",
    startedAt: "2027-03-15T19:40:00.000Z",
    endedAt: null,
    endedBy: null,
    person: { kind: "named", name: "Sanne Bakker" },
    drainCount: 3,
    failedCount: 0,
  },
  {
    id: "round-3",
    startedAt: "2027-03-14T19:30:00.000Z",
    endedAt: "2027-03-14T20:45:00.000Z",
    endedBy: "person",
    person: { kind: "memberOf", workingGroupName: "Zuid" },
    drainCount: 8,
    failedCount: 1,
  },
  {
    id: "round-2",
    startedAt: "2027-03-11T19:05:00.000Z",
    endedAt: "2027-03-11T19:50:00.000Z",
    endedBy: "system",
    person: { kind: "named", name: "Daan Smit" },
    drainCount: 5,
    failedCount: 2,
  },
  {
    id: "round-1",
    startedAt: "2027-03-08T20:00:00.000Z",
    endedAt: "2027-03-08T20:30:00.000Z",
    endedBy: "person",
    person: { kind: "deletedAccount" },
    drainCount: 0,
    failedCount: 0,
  },
];
