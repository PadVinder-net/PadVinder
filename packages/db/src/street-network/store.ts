import { arrayOverlaps, inArray } from "drizzle-orm";
import type { Db } from "../client";
import { streetAddresses, streetNetworkCells, streetSegments } from "../schema";
import { advisoryXactLock, excluded, now } from "../sql";
import { type StreetCell, cellOf } from "./cells";
import { cutWays, reassembleWays, type SegmentDraft } from "./cut-ways";
import type { OsmAddress, OsmWay } from "./overpass";

// One number for "street network writes", so two fetches never cut the same ways at once.
export const STREET_NETWORK_LOCK = 7_301_100_002;
const CHUNK = 1000;

const chunks = <T>(items: readonly T[]): T[][] => {
  const result: T[][] = [];
  for (let at = 0; at < items.length; at += CHUNK) result.push(items.slice(at, at + CHUNK));
  return result;
};

/**
 * Stores a fetched part of the street network. Ways are cut where they meet, also where they meet
 * a way stored earlier, so a way loaded later cuts the stored one at the shared node. One
 * transaction, under a lock.
 */
export async function storeStreetNetwork(
  db: Db,
  input: {
    response: { ways: OsmWay[]; addresses: OsmAddress[] };
    cells: readonly StreetCell[];
    source: string;
  },
): Promise<{ segments: number; addresses: number }> {
  const { response, cells, source } = input;
  return db.transaction(async (tx) => {
    await advisoryXactLock(tx, STREET_NETWORK_LOCK);

    const fetchedIds = new Set(response.ways.map((way) => way.id));
    const fetchedNodeIds = [...new Set(response.ways.flatMap((way) => way.nodes.map((n) => n.id)))];

    // The stored ways that are fetched again or share a node with a fetched way.
    const relatedIds = new Set<number>(fetchedIds);
    for (const part of chunks(fetchedNodeIds)) {
      const rows = await tx
        .select({ osmWayId: streetSegments.osmWayId })
        .from(streetSegments)
        .where(arrayOverlaps(streetSegments.nodeIds, part));
      for (const row of rows) relatedIds.add(row.osmWayId);
    }
    const stored: SegmentDraft[] = [];
    for (const part of chunks([...relatedIds])) {
      const rows = await tx
        .select()
        .from(streetSegments)
        .where(inArray(streetSegments.osmWayId, part));
      for (const row of rows) {
        stored.push({
          osmWayId: row.osmWayId,
          segmentIndex: row.segmentIndex,
          nodeIds: row.nodeIds,
          coordinates: row.geom.coordinates as [number, number][],
          highway: row.highway,
          name: row.name,
        });
      }
    }

    // Every stored end node stays a cut, so a cut made earlier is never undone.
    const keep = new Set<number>();
    for (const segment of stored) {
      keep.add(segment.nodeIds[0]!);
      keep.add(segment.nodeIds[segment.nodeIds.length - 1]!);
    }
    const reassembled = reassembleWays(stored).filter((way) => !fetchedIds.has(way.id));
    const drafts = cutWays([...response.ways, ...reassembled], keep);

    const wayIds = [...new Set(drafts.map((draft) => draft.osmWayId)), ...relatedIds];
    for (const part of chunks([...new Set(wayIds)])) {
      await tx.delete(streetSegments).where(inArray(streetSegments.osmWayId, part));
    }
    for (const part of chunks(drafts)) {
      await tx.insert(streetSegments).values(
        part.map((draft) => {
          const [longitude, latitude] = draft.coordinates[0]!;
          return {
            osmWayId: draft.osmWayId,
            segmentIndex: draft.segmentIndex,
            nodeIds: draft.nodeIds,
            geom: { type: "LineString" as const, coordinates: draft.coordinates },
            highway: draft.highway,
            name: draft.name,
            ...cellOf({ longitude, latitude }),
          };
        }),
      );
    }

    const addresses = [
      ...new Map(response.addresses.map((a) => [`${a.osmType}/${a.osmId}`, a])).values(),
    ];
    for (const part of chunks(addresses)) {
      await tx
        .insert(streetAddresses)
        .values(
          part.map((address) => ({
            osmType: address.osmType,
            osmId: address.osmId,
            street: address.street,
            houseNumber: address.houseNumber,
            location: { x: address.longitude, y: address.latitude },
            ...cellOf(address),
          })),
        )
        .onConflictDoUpdate({
          target: [streetAddresses.osmType, streetAddresses.osmId],
          set: {
            street: excluded(streetAddresses.street),
            houseNumber: excluded(streetAddresses.houseNumber),
            location: excluded(streetAddresses.location),
            cellX: excluded(streetAddresses.cellX),
            cellY: excluded(streetAddresses.cellY),
            fetchedAt: now(),
          },
        });
    }

    if (cells.length > 0) {
      await tx
        .insert(streetNetworkCells)
        .values(cells.map((cell) => ({ ...cell, source })))
        .onConflictDoNothing();
    }
    return { segments: drafts.length, addresses: addresses.length };
  });
}
