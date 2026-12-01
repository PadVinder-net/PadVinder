import type { ReactNode } from "react";

export type MapSplitLayoutProps = { table: ReactNode; map: ReactNode };

/** From 1024 px the table on the left and the map on the right; narrower, the map first. */
export function MapSplitLayout({ table, map }: MapSplitLayoutProps) {
  return (
    <div className="flex flex-col gap-4 lg:grid lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
      <div className="h-[50dvh] lg:sticky lg:top-4 lg:order-2 lg:h-[calc(100dvh-8rem)]">{map}</div>
      <div className="min-w-0 lg:order-1">{table}</div>
    </div>
  );
}
