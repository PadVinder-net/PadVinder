import type { MapBounds } from "./map-types";

/** The margin around a confining box, as a share of its width and height on each side. */
export const CONFINE_MARGIN = 0.05;

/** The closest a confined map zooms in: its longer side then shows this many meters. */
export const CONFINE_MIN_SPAN_M = 10;

const EARTH_CIRCUMFERENCE_M = 40075016.686;

const mercatorX = (longitude: number) => (longitude + 180) / 360;
const mercatorY = (latitude: number) => {
  const phi = (latitude * Math.PI) / 180;
  return (1 - Math.log(Math.tan(Math.PI / 4 + phi / 2)) / Math.PI) / 2;
};
const longitudeOf = (x: number) => x * 360 - 180;
const latitudeOf = (y: number) => (Math.atan(Math.sinh(Math.PI * (1 - 2 * y))) * 180) / Math.PI;

/** `bounds` with a margin of `share` of its width and height on each side. */
export function withMargin(bounds: MapBounds, share = CONFINE_MARGIN): MapBounds {
  const [west, south, east, north] = bounds;
  const x0 = mercatorX(west);
  const x1 = mercatorX(east);
  const y0 = mercatorY(north);
  const y1 = mercatorY(south);
  const dx = (x1 - x0) * share;
  const dy = (y1 - y0) * share;
  return [longitudeOf(x0 - dx), latitudeOf(y1 + dy), longitudeOf(x1 + dx), latitudeOf(y0 - dy)];
}

/**
 * The limits that keep a map of `width` by `height` CSS pixels on `bounds`: `maxBounds` is
 * `bounds` widened to the map's shape, so MapLibre stops zooming out exactly where the whole box
 * shows and never pans past it; `maxZoom` is where the longer side shows `CONFINE_MIN_SPAN_M`.
 * A box smaller than that span grows to it first, so the two limits never cross.
 */
export function confineLimits(
  bounds: MapBounds,
  width: number,
  height: number,
): { maxBounds: MapBounds; maxZoom: number } {
  const [west, south, east, north] = bounds;
  const middleLatitude = (south + north) / 2;
  const metersPerUnit = EARTH_CIRCUMFERENCE_M * Math.cos((middleLatitude * Math.PI) / 180);
  const minSpan = CONFINE_MIN_SPAN_M / metersPerUnit;

  const centerX = (mercatorX(west) + mercatorX(east)) / 2;
  const centerY = (mercatorY(north) + mercatorY(south)) / 2;
  let spanX = Math.max(mercatorX(east) - mercatorX(west), minSpan);
  let spanY = Math.max(mercatorY(south) - mercatorY(north), minSpan);
  if (width > 0 && height > 0) {
    const aspect = width / height;
    if (spanX / spanY < aspect) spanX = spanY * aspect;
    else spanY = spanX / aspect;
  }

  const maxZoom = zoomShowing(CONFINE_MIN_SPAN_M, middleLatitude, width, height);
  return {
    maxBounds: [
      longitudeOf(centerX - spanX / 2),
      latitudeOf(centerY + spanY / 2),
      longitudeOf(centerX + spanX / 2),
      latitudeOf(centerY - spanY / 2),
    ],
    maxZoom,
  };
}

/** The zoom at which the longer side of a map of `width` by `height` CSS pixels shows `spanM`
 *  meters at `latitude`, for tiles of 512 pixels. */
export function zoomShowing(spanM: number, latitude: number, width: number, height: number) {
  const metersPerUnit = EARTH_CIRCUMFERENCE_M * Math.cos((latitude * Math.PI) / 180);
  const metersPerPixel = spanM / Math.max(width, height, 1);
  return Math.log2(metersPerUnit / (512 * metersPerPixel));
}
