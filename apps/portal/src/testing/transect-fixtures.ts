import type { DrainMapPoint, Transect, TransectDrain } from "@padvinder/contracts";
import { coordinatorMeFixture } from "@padvinder/contracts/fixtures";
import type { MapPosition } from "@padvinder/ui/map";

// Made-up drains and a made-up line along latitude 52.03 for the editor's tests. The line runs
// east from A through B to C; 0.001 degrees of longitude is about 68 m there.

export const organizationId = coordinatorMeFixture.memberships[0]!.workingGroup.organization.id;
export const northGroup = coordinatorMeFixture.memberships[0]!.workingGroup;

export const POINTS = {
  A: { longitude: 5.17, latitude: 52.03 },
  B: { longitude: 5.172, latitude: 52.03 },
  C: { longitude: 5.174, latitude: 52.03 },
} satisfies Record<string, MapPosition>;

const drainId = (n: number) => `0192f3c0-0000-7000-8000-0000000d${String(n).padStart(4, "0")}`;

/** d1 lies along A–B, d2 along B–C, d3 far from both. */
export const DRAINS = {
  d1: { id: drainId(1), municipalId: "VBS-001", longitude: 5.171, latitude: 52.03005 },
  d2: { id: drainId(2), municipalId: "VBS-002", longitude: 5.173, latitude: 52.03005 },
  d3: { id: drainId(3), municipalId: "VBS-003", longitude: 5.171, latitude: 52.031 },
};

export const lineDrains = Object.values(DRAINS).map((drain) => ({
  id: drain.id,
  municipalId: drain.municipalId,
  street: null,
  houseNumber: null,
  position: { longitude: drain.longitude, latitude: drain.latitude },
}));

export const drainMapPoints: DrainMapPoint[] = Object.values(DRAINS).map((drain) => ({
  ...drain,
  street: null,
  houseNumber: null,
  farFromStreet: false,
  transectColor: null,
  checkStatus: { status: "due", lastCheckedAt: null, lastAttempt: null, failedThreeTimes: false },
}));

export function transectDrain(
  drain: (typeof DRAINS)[keyof typeof DRAINS],
  position: number | null,
  alongLine = true,
): TransectDrain {
  return { ...drain, street: null, houseNumber: null, position, alongLine };
}

const at = (p: MapPosition): [number, number] => [p.longitude, p.latitude];

/** Rondje Noord: A to B, with d1 on it. */
export function transectFixture(overrides: Partial<Transect> = {}): Transect {
  return {
    id: "0192f3c0-0000-7000-8000-0000000e0001",
    organizationId,
    workingGroup: { id: northGroup.id, name: northGroup.name },
    kind: "drain",
    name: "Rondje Noord",
    color: "#1f77b4",
    active: true,
    lengthM: 137,
    checkStatus: { status: "due", decidingAttemptAt: null },
    runningRounds: [],
    line: { type: "LineString", coordinates: [at(POINTS.A), at(POINTS.B)] },
    waypoints: { type: "MultiPoint", coordinates: [at(POINTS.A), at(POINTS.B)] },
    drains: [transectDrain(DRAINS.d1, 1)],
    alongDrains: [],
    updatedAt: "2026-12-01T10:00:00.000000+00:00",
    mayEdit: true,
    ...overrides,
  };
}

/** A street network with one made-up segment; the fake editor only needs one to be there. */
export const streetNetworkFixture = {
  type: "FeatureCollection" as const,
  features: [
    {
      type: "Feature" as const,
      properties: { highway: "residential", name: "Voorbeeldstraat" },
      geometry: { type: "LineString" as const, coordinates: [at(POINTS.A), at(POINTS.C)] },
    },
  ],
};
