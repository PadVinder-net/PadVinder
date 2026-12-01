import { z } from "zod";
import { WALKABLE_HIGHWAYS } from "./overpass-query";

export type OsmWay = {
  id: number;
  highway: string;
  name: string | null;
  nodes: { id: number; longitude: number; latitude: number }[];
};
export type OsmAddress = {
  osmType: "node" | "way" | "relation";
  osmId: number;
  street: string;
  houseNumber: string;
  longitude: number;
  latitude: number;
};

export class OverpassResponseError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "OverpassResponseError";
  }
}

/** The spec's rule: a walkable `highway`, not a motor road, not closed to foot traffic. */
export function isWalkable(tags: Record<string, string>): boolean {
  if (!tags.highway || !WALKABLE_HIGHWAYS.includes(tags.highway)) return false;
  if (tags.motorroad === "yes" || tags.foot === "no") return false;
  if ((tags.access === "no" || tags.access === "private") && tags.foot !== "yes") return false;
  return true;
}

const elementSchema = z.object({
  type: z.string(),
  id: z.number(),
  lat: z.number().optional(),
  lon: z.number().optional(),
  nodes: z.array(z.number()).optional(),
  center: z.object({ lat: z.number(), lon: z.number() }).optional(),
  tags: z.record(z.string(), z.string()).optional(),
});
const responseSchema = z.object({
  remark: z.string().optional(),
  elements: z.array(elementSchema),
});

export function parseOverpassResponse(json: unknown): { ways: OsmWay[]; addresses: OsmAddress[] } {
  const remark =
    typeof json === "object" && json !== null && "remark" in json
      ? (json as { remark: unknown }).remark
      : undefined;
  if (typeof remark === "string" && /runtime (error|remark)/.test(remark)) {
    throw new OverpassResponseError("Overpass reported a runtime problem");
  }
  const parsed = responseSchema.safeParse(json);
  if (!parsed.success) throw new OverpassResponseError("Overpass response has no elements");

  const positions = new Map<number, { longitude: number; latitude: number }>();
  for (const element of parsed.data.elements) {
    if (element.type === "node" && element.lat !== undefined && element.lon !== undefined) {
      positions.set(element.id, { longitude: element.lon, latitude: element.lat });
    }
  }

  const ways: OsmWay[] = [];
  const addresses: OsmAddress[] = [];
  for (const element of parsed.data.elements) {
    const tags = element.tags ?? {};
    if (element.type === "way" && element.nodes && isWalkable(tags)) {
      const nodes: OsmWay["nodes"] = [];
      for (const nodeId of element.nodes) {
        const position = positions.get(nodeId);
        if (!position) break;
        nodes.push({ id: nodeId, ...position });
      }
      if (nodes.length === element.nodes.length && nodes.length >= 2) {
        ways.push({ id: element.id, highway: tags.highway!, name: tags.name ?? null, nodes });
      }
    }
    const street = tags["addr:street"];
    const houseNumber = tags["addr:housenumber"];
    if (
      street &&
      houseNumber &&
      (element.type === "node" || element.type === "way" || element.type === "relation")
    ) {
      const at =
        element.type === "node"
          ? element.lat !== undefined && element.lon !== undefined
            ? { lat: element.lat, lon: element.lon }
            : undefined
          : element.center;
      if (at) {
        addresses.push({
          osmType: element.type,
          osmId: element.id,
          street,
          houseNumber,
          longitude: at.lon,
          latitude: at.lat,
        });
      }
    }
  }
  return { ways, addresses };
}
