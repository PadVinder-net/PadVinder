import type { StyleSpecification } from "maplibre-gl";

const HAS_SCHEME = /^[a-z][a-z0-9+.-]*:/i;

function resolveUrl(value: string, base: URL): string {
  if (HAS_SCHEME.test(value)) return value;
  const brace = value.indexOf("{");
  if (brace === -1) return new URL(value, base).href;
  // new URL would percent-encode the braces, so resolve only the part before the first one.
  const head = value.slice(0, brace);
  const resolvedHead = head === "" ? base.href.replace(/[^/]*$/, "") : new URL(head, base).href;
  return resolvedHead + value.slice(brace);
}

/**
 * Makes the relative URLs of a style absolute against the style's own URL, because MapLibre
 * resolves them against the page when the style is given as an object.
 */
export function resolveStyleUrls(
  style: StyleSpecification,
  styleUrl: string,
  pageUrl: string,
): StyleSpecification {
  const base = new URL(styleUrl, pageUrl);
  const result: StyleSpecification = structuredClone(style);

  if (typeof result.sprite === "string") {
    result.sprite = resolveUrl(result.sprite, base);
  } else if (Array.isArray(result.sprite)) {
    result.sprite = result.sprite.map((entry) => ({ ...entry, url: resolveUrl(entry.url, base) }));
  }
  if (typeof result.glyphs === "string") result.glyphs = resolveUrl(result.glyphs, base);

  for (const source of Object.values(result.sources ?? {})) {
    if ("url" in source && typeof source.url === "string")
      source.url = resolveUrl(source.url, base);
    if ("tiles" in source && Array.isArray(source.tiles)) {
      source.tiles = source.tiles.map((tile) => resolveUrl(tile, base));
    }
  }
  return result;
}
