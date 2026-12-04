import type { AppMap, AppMapDrain, AppMapDrainTransect, AppMapTransect } from "../app-map";

// Made-up data around the map fixture's tile (Houten, centre 5.17456, 52.03222).
const rondjeNoordId = "01a3f1c0-5a10-7a01-8b01-0a1b2c3d4e01";
const stationsrouteId = "01a3f1c0-5a10-7a02-8b02-0a1b2c3d4e02";
const berkenpadId = "01a3f1c0-5a10-7a03-8b03-0a1b2c3d4e03";

export const appMapRondjeNoord: AppMapDrainTransect = {
  id: rondjeNoordId,
  name: "Rondje Noord",
  color: "#1e88e5",
  workingGroupName: "Noord",
  shown: true,
};
export const appMapStationsroute: AppMapDrainTransect = {
  id: stationsrouteId,
  name: "Stationsroute",
  color: "#8e24aa",
  workingGroupName: "Zuid",
  shown: true,
};
/** On a route of another group: not shown to the person. */
export const appMapBerkenpadOfOthers: AppMapDrainTransect = {
  id: berkenpadId,
  name: "Berkenpad",
  color: "#00897b",
  workingGroupName: "Zuid",
  shown: false,
};

function drain(
  n: number,
  fields: Partial<AppMapDrain> & Pick<AppMapDrain, "longitude" | "latitude">,
): AppMapDrain {
  const suffix = String(n).padStart(3, "0");
  return {
    id: `01a3f1c0-5a10-7b${suffix.slice(1)}-9c0${n}-0a1b2c3d4f0${n}`,
    municipalId: `VBS-${suffix}`,
    type: null,
    street: null,
    houseNumber: null,
    transects: [],
    checkStatus: { status: "due", lastCheckedAt: null, lastAttempt: null, failedThreeTimes: false },
    ownChecks: [],
    ...fields,
  };
}

export const appMapDrainsFixture: AppMapDrain[] = [
  drain(1, {
    longitude: 5.1705,
    latitude: 52.0305,
    street: "Esdoornlaan",
    houseNumber: "12",
    type: "kolk 300x500",
    transects: [appMapRondjeNoord],
  }),
  drain(2, {
    longitude: 5.1722,
    latitude: 52.0312,
    street: "Esdoornlaan",
    houseNumber: "14",
    type: "kolk 300x500",
    transects: [appMapRondjeNoord, appMapBerkenpadOfOthers],
  }),
  drain(3, {
    longitude: 5.1741,
    latitude: 52.0321,
    street: "Esdoornlaan",
    transects: [appMapRondjeNoord],
  }),
  drain(4, {
    longitude: 5.1765,
    latitude: 52.0328,
    street: "Stationsweg",
    houseNumber: "3",
    type: "trottoirkolk",
    transects: [appMapStationsroute],
  }),
  drain(5, { longitude: 5.1782, latitude: 52.0335, street: "Stationsweg", houseNumber: "9" }),
  drain(6, { longitude: 5.1802, latitude: 52.0342 }),
];

/** The person's own check of drain 1, still changeable at the fixture's "now" (2027-03-12 20:30). */
export const appMapOwnCheck: AppMapDrain["ownChecks"][number] = {
  id: "01a3f1c0-5a10-7f40-8a40-0a1b2c3d4e40",
  drainId: appMapDrainsFixture[0]!.id,
  roundId: null,
  observedAt: "2027-03-12T20:05:00+01:00",
  receivedAt: "2027-03-12T20:05:02+01:00",
  updatedAt: "2027-03-12T20:05:02+01:00",
  changed: false,
  outcome: "empty",
  failureReason: null,
  failureText: null,
  note: null,
  animals: [],
  location: null,
  mayChangeUntil: "2027-03-13T20:05:00+01:00",
};

/** Somebody else walking Rondje Noord since 20:10. */
export const appMapRunningRound: AppMapTransect["runningRounds"][number] = {
  id: "01a3f1c0-5a10-7f30-8a30-0a1b2c3d4e30",
  startedAt: "2027-03-12T20:10:00+01:00",
  isOwn: false,
  person: { kind: "named", name: "Sanne" },
};

function line(...coordinates: [number, number][]): AppMapTransect["line"] {
  return { type: "LineString", coordinates };
}

export const appMapTransectsFixture: AppMapTransect[] = [
  {
    id: rondjeNoordId,
    name: "Rondje Noord",
    kind: "drain",
    color: "#1e88e5",
    workingGroup: { id: "01a3f1c0-5a10-7c01-8d01-0a1b2c3d4a01", name: "Noord" },
    drainCount: 3,
    lengthM: 820,
    checkStatus: { status: "due", decidingAttemptAt: null },
    runningRounds: [],
    line: line([5.1695, 52.03], [5.1722, 52.0312], [5.1741, 52.0321], [5.1748, 52.0324]),
  },
  {
    id: stationsrouteId,
    name: "Stationsroute",
    kind: "drain",
    color: "#8e24aa",
    workingGroup: { id: "01a3f1c0-5a10-7c02-8d02-0a1b2c3d4a02", name: "Zuid" },
    drainCount: 1,
    lengthM: 1250,
    checkStatus: { status: "due", decidingAttemptAt: null },
    runningRounds: [],
    line: line([5.1755, 52.0324], [5.1765, 52.0328], [5.1782, 52.0335], [5.181, 52.0346]),
  },
];

/** One organization: six drains (two without a route), two shown routes, one drain also on a route of another group. */
export const appMapFixture: AppMap = {
  organizations: [
    {
      id: "01a3f1c0-5a10-7d01-8e01-0a1b2c3d4b01",
      name: "Paddentrek Voorbeeldstad",
      drains: appMapDrainsFixture,
      transects: appMapTransectsFixture,
    },
  ],
};

/** The same, plus a second organization with one drain. */
export const appMapTwoOrganizationsFixture: AppMap = {
  organizations: [
    ...appMapFixture.organizations,
    {
      id: "01a3f1c0-5a10-7d02-8e02-0a1b2c3d4b02",
      name: "Paddenwerkgroep Fictiefdorp",
      drains: [
        {
          id: "01a3f1c0-5a10-7e01-8f01-0a1b2c3d4c01",
          municipalId: "FD-001",
          type: null,
          street: "Dorpsstraat",
          houseNumber: null,
          longitude: 5.1685,
          latitude: 52.0285,
          transects: [],
          checkStatus: {
            status: "due",
            lastCheckedAt: null,
            lastAttempt: null,
            failedThreeTimes: false,
          },
          ownChecks: [],
        },
      ],
      transects: [],
    },
  ],
};
