import type { Map as MapLibreMap, MapSourceDataEvent } from "maplibre-gl";
import { useEffect, useState } from "react";
import { Modal } from "../modal";
import { mapAttributions, parseAttribution } from "./attribution";

/**
 * The map's sources, credited as plain text in the corner. The text is a button that opens a
 * dialog with the sources' links, so a stray tap on the map never leaves the app (the
 * maintainer's request, 11 December 2026). The links stay one tap away for the licence.
 */
export function MapAttribution({
  attributions,
  defaultOpen = false,
}: {
  attributions: readonly string[];
  /** Opens with the dialog shown, for its story. */
  defaultOpen?: boolean;
}) {
  const [open, setOpen] = useState(defaultOpen);
  if (attributions.length === 0) return null;
  const parts = attributions.map(parseAttribution);
  const links = parts.flatMap((part) => part.links);
  return (
    <>
      <button
        type="button"
        aria-haspopup="dialog"
        onClick={() => setOpen(true)}
        className="flex items-center gap-1 text-left text-black/75"
      >
        <svg
          aria-hidden="true"
          viewBox="0 0 24 24"
          className="size-3 shrink-0"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.5"
          strokeLinecap="round"
        >
          <circle cx="12" cy="12" r="10" />
          <path d="M12 16v-4M12 8h.01" />
        </svg>
        <span>{parts.map((part) => part.text).join(" · ")}</span>
      </button>
      <Modal open={open} title="Bronnen van de kaart" onClose={() => setOpen(false)}>
        <p>{parts.map((part) => part.text).join(" · ")}</p>
        {links.length > 0 && (
          <>
            <p className="mt-3 text-muted-foreground">Een link opent een andere website.</p>
            <ul className="mt-1">
              {links.map((link) => (
                <li key={link.href + link.label}>
                  <a
                    href={link.href}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex min-h-11 items-center text-primary underline underline-offset-4"
                  >
                    {link.label}
                  </a>
                </li>
              ))}
            </ul>
          </>
        )}
      </Modal>
    </>
  );
}

/** The map's attributions, read again whenever a source's metadata (its TileJSON) arrives. */
export function useMapAttributions(map: MapLibreMap | null): string[] {
  const [attributions, setAttributions] = useState<string[]>([]);
  useEffect(() => {
    if (!map) return;
    const update = () =>
      setAttributions((current) => {
        const next = mapAttributions(map);
        return next.join("\n") === current.join("\n") ? current : next;
      });
    const onSourceData = (event: MapSourceDataEvent) => {
      if (event.sourceDataType === "metadata") update();
    };
    update();
    map.on("sourcedata", onSourceData);
    map.on("styledata", update);
    return () => {
      map.off("sourcedata", onSourceData);
      map.off("styledata", update);
    };
  }, [map]);
  return attributions;
}
