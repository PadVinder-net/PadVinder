import type { OsmWay } from "./overpass";

export type SegmentDraft = {
  osmWayId: number;
  segmentIndex: number;
  nodeIds: number[];
  coordinates: [number, number][];
  highway: string;
  name: string | null;
};

/**
 * Cuts each way at every inner node that another way also uses, that the way itself repeats, or
 * that is in `keepCutNodeIds`. A crossing then has identical coordinates in all its segments.
 */
export function cutWays(
  ways: readonly OsmWay[],
  keepCutNodeIds: ReadonlySet<number>,
): SegmentDraft[] {
  const usedBy = new Map<number, Set<number>>();
  for (const way of ways) {
    for (const node of way.nodes) {
      const users = usedBy.get(node.id) ?? new Set<number>();
      users.add(way.id);
      usedBy.set(node.id, users);
    }
  }
  const drafts: SegmentDraft[] = [];
  for (const way of ways) {
    const counts = new Map<number, number>();
    for (const node of way.nodes) counts.set(node.id, (counts.get(node.id) ?? 0) + 1);
    const isCut = (nodeId: number) =>
      (usedBy.get(nodeId)?.size ?? 0) > 1 ||
      (counts.get(nodeId) ?? 0) > 1 ||
      keepCutNodeIds.has(nodeId);

    let current: OsmWay["nodes"] = [];
    let segmentIndex = 0;
    const flush = () => {
      drafts.push({
        osmWayId: way.id,
        segmentIndex: segmentIndex++,
        nodeIds: current.map((node) => node.id),
        coordinates: current.map((node) => [node.longitude, node.latitude]),
        highway: way.highway,
        name: way.name,
      });
    };
    way.nodes.forEach((node, at) => {
      current.push(node);
      const inner = at > 0 && at < way.nodes.length - 1;
      if (inner && isCut(node.id)) {
        flush();
        current = [node];
      }
    });
    if (current.length >= 2) flush();
  }
  return drafts;
}

/** Joins the stored segments of each way in `segmentIndex` order; the shared joint appears once. */
export function reassembleWays(segments: readonly SegmentDraft[]): OsmWay[] {
  const byWay = new Map<number, SegmentDraft[]>();
  for (const segment of segments) {
    byWay.set(segment.osmWayId, [...(byWay.get(segment.osmWayId) ?? []), segment]);
  }
  return [...byWay.entries()].map(([id, parts]) => {
    parts.sort((a, b) => a.segmentIndex - b.segmentIndex);
    const nodes: OsmWay["nodes"] = [];
    parts.forEach((part, partIndex) => {
      part.nodeIds.forEach((nodeId, at) => {
        if (partIndex > 0 && at === 0) return;
        const [longitude, latitude] = part.coordinates[at]!;
        nodes.push({ id: nodeId, longitude, latitude });
      });
    });
    return { id, highway: parts[0]!.highway, name: parts[0]!.name, nodes };
  });
}
