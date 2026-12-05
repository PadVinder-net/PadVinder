import type { ReactNode } from "react";
import { cn } from "../../lib/utils";

export type MapSplitLayoutProps = {
  table: ReactNode;
  map: ReactNode;
  /**
   * The map's share of a wide screen. A third leaves the table room (the maintainer, 5 December
   * 2026); the transect editor, where you draw on the map, keeps half.
   */
  mapShare?: "third" | "half";
};

/** From 1024 px the table on the left and the map on the right; narrower, the map first. */
export function MapSplitLayout({ table, map, mapShare = "third" }: MapSplitLayoutProps) {
  return (
    <div
      className={cn(
        "flex flex-col gap-4 lg:grid",
        mapShare === "third"
          ? "lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]"
          : "lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]",
      )}
    >
      <div className="h-[50dvh] lg:sticky lg:top-4 lg:order-2 lg:h-[calc(100dvh-8rem)]">{map}</div>
      <div className="min-w-0 lg:order-1">{table}</div>
    </div>
  );
}
