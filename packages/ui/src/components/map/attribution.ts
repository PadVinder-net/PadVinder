import type { Map as MapLibreMap } from "maplibre-gl";

export type MapAttributionLink = { label: string; href: string };

/** One source's credit: its text without markup, and the links it held. */
export type MapAttributionParts = { text: string; links: MapAttributionLink[] };

const collapse = (text: string) => text.replace(/\s+/g, " ").trim();

/**
 * Splits a source's attribution, which is HTML from the style, into plain text and its links.
 * Only http and https links are kept. DOMParser runs no scripts and loads nothing.
 */
export function parseAttribution(html: string): MapAttributionParts {
  const document = new DOMParser().parseFromString(html, "text/html");
  const links = Array.from(document.querySelectorAll("a[href]")).flatMap((anchor) => {
    const label = collapse(anchor.textContent ?? "");
    const href = anchor.getAttribute("href") ?? "";
    let protocol: string;
    try {
      protocol = new URL(href).protocol;
    } catch {
      return [];
    }
    return label && (protocol === "https:" || protocol === "http:") ? [{ label, href }] : [];
  });
  return { text: collapse(document.body.textContent ?? ""), links };
}

/** The distinct attributions of the map's sources, in the style's order. */
export function mapAttributions(map: MapLibreMap): string[] {
  const style = map.getStyle();
  const ids = Object.keys(style?.sources ?? {});
  const found = ids.flatMap((id) => {
    const attribution = map.getSource(id)?.attribution?.trim();
    return attribution ? [attribution] : [];
  });
  return [...new Set(found)];
}
