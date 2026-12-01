/**
 * What a MapLibre `error` event means for the map. Only an error before the style arrived
 * shows the message: after that, a failed tile, glyph or sprite leaves a working map.
 */
export function mapErrorOutcome({ styleArrived }: { styleArrived: boolean }): {
  state: "error";
  showMessage: boolean;
} {
  return { state: "error", showMessage: !styleArrived };
}
