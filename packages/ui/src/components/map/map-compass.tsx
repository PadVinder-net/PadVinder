import type { Map as MapLibreMap } from "maplibre-gl";
import { useEffect, useState } from "react";

/** A round button that turns the map back to north. Shown only while the map is turned. */
export function MapCompass({ map }: { map: MapLibreMap }) {
  const [bearing, setBearing] = useState(() => map.getBearing());
  useEffect(() => {
    const update = () => setBearing(map.getBearing());
    update();
    map.on("rotate", update);
    map.on("rotateend", update);
    return () => {
      map.off("rotate", update);
      map.off("rotateend", update);
    };
  }, [map]);
  if (bearing === 0) return null;
  return (
    <button
      type="button"
      aria-label="Draai de kaart terug naar het noorden"
      onClick={() => map.resetNorth()}
      className="pointer-events-auto flex size-11 cursor-pointer items-center justify-center rounded-full bg-white! shadow-md"
    >
      <svg
        viewBox="0 0 24 24"
        aria-hidden="true"
        className="size-7"
        style={{ transform: `rotate(${-bearing}deg)` }}
      >
        <path d="M12 2 L16 12 L8 12 Z" fill="#c8102e" />
        <path d="M12 22 L8 12 L16 12 Z" fill="#9ca3af" />
      </svg>
    </button>
  );
}
