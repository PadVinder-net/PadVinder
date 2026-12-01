import { MAP_COLORS } from "./map-colors";
import type { MapLegendItem, MapSymbol } from "./map-types";

export type MapLegendProps = { items: readonly MapLegendItem[] };

function LegendSymbol({ symbol }: { symbol: MapSymbol }) {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true" className="shrink-0">
      {symbol.kind === "line" && (
        <>
          <line x1="0" y1="8" x2="16" y2="8" stroke={MAP_COLORS.casing} strokeWidth="6" />
          <line x1="0" y1="8" x2="16" y2="8" stroke={symbol.color} strokeWidth="4" />
        </>
      )}
      {symbol.kind === "drain" && (
        <circle
          cx="8"
          cy="8"
          r="5.5"
          fill={symbol.color ?? MAP_COLORS.noTransectFill}
          stroke={
            symbol.farFromStreet
              ? MAP_COLORS.farFromStreetRing
              : symbol.color === null
                ? MAP_COLORS.noTransectRing
                : MAP_COLORS.drainRing
          }
          strokeWidth={symbol.farFromStreet ? 3 : 2}
        />
      )}
      {symbol.kind === "dashedRing" && (
        <circle
          cx="8"
          cy="8"
          r="6"
          fill="none"
          stroke={symbol.color}
          strokeWidth="2"
          strokeDasharray="3 2"
        />
      )}
    </svg>
  );
}

/** The key of a map: a symbol and a label per item, in order. */
export function MapLegend({ items }: MapLegendProps) {
  if (items.length === 0) return null;
  return (
    <div className="rounded-md bg-white/95 px-3 py-2 text-sm shadow">
      <ul aria-label="Legenda" className="m-0 flex list-none flex-col gap-1 p-0">
        {items.map((item) => (
          <li key={item.label} className="flex items-center gap-2">
            <LegendSymbol symbol={item.symbol} />
            {item.label}
          </li>
        ))}
      </ul>
    </div>
  );
}
