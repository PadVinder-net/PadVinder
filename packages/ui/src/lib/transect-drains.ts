import type { Position } from "geojson";
import type { MapPosition } from "../components/map/map-types";
import { isAlongLine, locateOnLine } from "./along-line";

export type LineDrain = {
  id: string;
  municipalId: string;
  street: string | null;
  houseNumber: string | null;
  position: MapPosition;
};

/**
 * The drains on the transect after the line changed: those the new line comes near are added,
 * those the old line was near and the new one is not are removed, every other ID stays.
 */
export function followLine(
  onTransect: readonly string[],
  drains: readonly LineDrain[],
  previousLine: readonly Position[],
  nextLine: readonly Position[],
): string[] {
  const added: string[] = [];
  const removed = new Set<string>();
  const present = new Set(onTransect);
  for (const drain of drains) {
    const before = isAlongLine(drain.position, previousLine);
    const after = isAlongLine(drain.position, nextLine);
    if (after && !before && !present.has(drain.id)) added.push(drain.id);
    if (before && !after) removed.add(drain.id);
  }
  return [...onTransect.filter((id) => !removed.has(id)), ...added];
}

function inWalkingOrder<T extends LineDrain>(drains: T[], line: readonly Position[]): T[] {
  return drains
    .map((drain) => ({ drain, at: locateOnLine(drain.position, line) }))
    .sort((a, b) => a.at - b.at || (a.drain.id < b.drain.id ? -1 : a.drain.id > b.drain.id ? 1 : 0))
    .map(({ drain }) => drain);
}

export function transectDrainLists(
  onTransect: readonly string[],
  drains: readonly LineDrain[],
  line: readonly Position[],
): { onTransect: (LineDrain & { alongLine: boolean })[]; alongNotOn: LineDrain[] } {
  const on = new Set(onTransect);
  return {
    onTransect: inWalkingOrder(
      drains
        .filter((drain) => on.has(drain.id))
        .map((drain) => ({ ...drain, alongLine: isAlongLine(drain.position, line) })),
      line,
    ),
    alongNotOn: inWalkingOrder(
      drains.filter((drain) => !on.has(drain.id) && isAlongLine(drain.position, line)),
      line,
    ),
  };
}
