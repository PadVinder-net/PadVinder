import type { TransectSummary } from "@padvinder/contracts";
import type { LineDrain } from "../../lib/transect-drains";
import { mapFixtureEditorDrains } from "../map/fixtures";

// Made-up transects and drains for stories and tests. The IDs and positions are those of the map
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
    checkStatus: { status: "due", decidingAttemptAt: null },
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
