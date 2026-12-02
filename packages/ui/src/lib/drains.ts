import type { DrainImportRow, DrainSrid } from "@padvinder/contracts";
import { formatLength } from "./format";

/** `Esdoornlaan, bij 14`, `Esdoornlaan`, or `–` without a street. */
export function streetText(street: string | null, houseNumber: string | null): string {
  if (street === null) return "–";
  return houseNumber === null ? street : `${street}, bij ${houseNumber}`;
}

export function drainCountText(n: number): string {
  return n === 1 ? "1 put" : `${n} putten`;
}

export function transectsText(names: readonly string[]): string {
  return names.length === 0 ? "geen" : names.join(", ");
}

/** The "Verandering" cell of the import overview; parts are joined with `·`. */
export function importChangeText(row: DrainImportRow): string {
  switch (row.change) {
    case "new":
      return row.farFromStreet ? "Nieuw · ver van een straat" : "Nieuw";
    case "unchanged":
      return "Ongewijzigd";
    case "missing":
      return "Niet meer in het bestand · blijft staan";
    case "changed": {
      const parts: string[] = [];
      if (row.typeChanged) {
        parts.push(`Type gewijzigd van ${row.typeFrom ?? "geen"} naar ${row.typeTo ?? "geen"}`);
      }
      if (row.movedM !== null) {
        parts.push(`${formatLength(Math.max(1, Math.round(row.movedM)))} verplaatst`);
      }
      return withNoLongerAlong(parts, row).join(" · ");
    }
  }
}

function withNoLongerAlong(parts: string[], row: DrainImportRow): string[] {
  return [...parts, ...row.noLongerAlong.map((t) => `ligt niet meer langs traject ${t.name}`)];
}

/** The sentence of the import dialog, before "Dit kun je niet ongedaan maken." */
export function importConfirmText(counts: { new: number; changed: number }): string {
  const { new: added, changed } = counts;
  if (added > 0 && changed > 0) {
    const first = added === 1 ? "Er komt 1 nieuwe put bij" : `Er komen ${added} nieuwe putten bij`;
    const second = changed === 1 ? "1 put verandert" : `${changed} putten veranderen`;
    return `${first} en ${second}.`;
  }
  if (added > 0) {
    return added === 1 ? "Er komt 1 nieuwe put bij." : `Er komen ${added} nieuwe putten bij.`;
  }
  if (changed > 0) {
    return changed === 1 ? "Er verandert 1 put." : `Er veranderen ${changed} putten.`;
  }
  return "Er verandert niets aan de putten.";
}

const sridLabels: Record<DrainSrid, string> = {
  28992: "RD New (EPSG:28992)",
  4326: "WGS84 (EPSG:4326)",
  4258: "ETRS89 (EPSG:4258)",
};

export function sridLabel(srid: DrainSrid): string {
  return sridLabels[srid];
}
