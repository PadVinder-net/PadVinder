import { drainProperties } from "./features";
import type { MapDrain } from "./map-types";

export type DrainMarkerProps = {
  drain: Omit<MapDrain, "position" | "id">;
};

/** The largest marker (the next drain's) fits this box, so markers in a list line up. */
const BOX_PX = 32;

/** A drain's map marker outside the map, in the same colors and sizes as on the map. */
export function DrainMarker({ drain }: DrainMarkerProps) {
  const marker = drainProperties({ ...drain, id: "" });
  const center = BOX_PX / 2;
  // MapLibre draws a circle's stroke outside its radius; SVG centers it on the radius.
  const strokeRadius = marker.radius + marker.strokeWidth / 2;
  return (
    <svg
      width={BOX_PX}
      height={BOX_PX}
      viewBox={`0 0 ${BOX_PX} ${BOX_PX}`}
      aria-hidden="true"
      className="shrink-0"
    >
      <circle
        cx={center}
        cy={center}
        r={strokeRadius}
        fill={marker.fill}
        stroke={marker.stroke}
        strokeWidth={marker.strokeWidth}
      />
      {marker.label !== null && (
        <text
          x={center}
          y={center}
          textAnchor="middle"
          dominantBaseline="central"
          fontSize={11}
          fontWeight={700}
          fill={marker.labelColor}
        >
          {marker.label}
        </text>
      )}
    </svg>
  );
}
