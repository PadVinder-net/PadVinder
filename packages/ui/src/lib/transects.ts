import { drainCountText } from "./drains";
import { formatLength } from "./format";

type SubtitleParts = {
  kind: "drain" | "regular";
  workingGroupName: string;
  drainCount: number;
  lengthM: number;
};

/** `8 putten · 1,1 km` */
export function transectCountsText(drainCount: number, lengthM: number): string {
  return `${drainCountText(drainCount)} · ${formatLength(lengthM)}`;
}

/** The subtitle without the `Actief` part, for the editor, which puts the switch after it. */
export function transectSubtitleParts({
  kind,
  workingGroupName,
  drainCount,
  lengthM,
}: SubtitleParts): string {
  const parts = [workingGroupName, transectCountsText(drainCount, lengthM)];
  return (kind === "drain" ? ["Puttenroute", ...parts] : parts).join(" · ");
}

/** The detail page's subtitle: `Puttenroute · Noord · 8 putten · 1,1 km · Actief ✓` */
export function transectSubtitle(parts: SubtitleParts & { active: boolean }): string {
  return `${transectSubtitleParts(parts)} · Actief ${parts.active ? "✓" : "✗"}`;
}

/** The legend entry of a transect: `Rondje Noord · 1,1 km` */
export function transectLegendLabel(name: string, lengthM: number): string {
  return `${name} · ${formatLength(lengthM)}`;
}
