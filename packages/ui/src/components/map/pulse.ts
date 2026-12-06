import type { Map as MapLibreMap } from "maplibre-gl";
import { MAP_SOURCE_IDS } from "./layers";

/** How long a pulse takes, out and back, in milliseconds. */
export const PULSE_MS = 300;

/** Grows a drain's circle briefly and back, through its feature state `pulse` (0 to 1). */
export function pulseDrain(map: MapLibreMap, drainId: string): void {
  const target = { source: MAP_SOURCE_IDS.drains, id: drainId };
  if (!map.getSource(target.source)) return;
  const start = performance.now();
  const step = (now: number) => {
    if (!map.getSource(target.source)) return;
    const progress = Math.min((now - start) / PULSE_MS, 1);
    map.setFeatureState(target, { pulse: Math.sin(progress * Math.PI) });
    if (progress < 1) requestAnimationFrame(step);
    else map.removeFeatureState(target, "pulse");
  };
  requestAnimationFrame(step);
}
