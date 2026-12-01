import { MAP_COLORS } from "./map-colors";

export const MAP_IMAGE_IDS = {
  ringDark: "padvinder-ring-dark",
  ringGrey: "padvinder-ring-grey",
  ringOrange: "padvinder-ring-orange",
} as const;

/** The colour of each dashed ring image. */
export const MAP_IMAGE_COLORS = {
  [MAP_IMAGE_IDS.ringDark]: MAP_COLORS.noTransectRing,
  [MAP_IMAGE_IDS.ringGrey]: MAP_COLORS.importMissing,
  [MAP_IMAGE_IDS.ringOrange]: MAP_COLORS.importChanged,
} as const;

export type DashedRingOptions = {
  color: string;
  /** Radius of the ring's centre line, in CSS pixels. */
  radius: number;
  /** Width of the ring, in CSS pixels. */
  width: number;
  /** Number of dashes; there are as many gaps. */
  dashes: number;
  pixelRatio: number;
};

function parseHex(color: string): [number, number, number] {
  const match = /^#([0-9a-f]{6})$/i.exec(color);
  if (!match?.[1]) throw new Error("dashedRingImage needs a #rrggbb color");
  const value = Number.parseInt(match[1], 16);
  return [(value >> 16) & 255, (value >> 8) & 255, value & 255];
}

/** An RGBA bitmap of a dashed ring, for `map.addImage`. Dashes start at angle 0 (east),
 *  going clockwise on screen. */
export function dashedRingImage({ color, radius, width, dashes, pixelRatio }: DashedRingOptions): {
  width: number;
  height: number;
  data: Uint8ClampedArray;
} {
  const [r, g, b] = parseHex(color);
  const side = (2 * (radius + width) + 2) * pixelRatio;
  const data = new Uint8ClampedArray(side * side * 4);
  const centre = side / 2;
  const inner = (radius - width / 2) * pixelRatio;
  const outer = (radius + width / 2) * pixelRatio;
  const segment = (2 * Math.PI) / (2 * dashes);
  for (let y = 0; y < side; y++) {
    for (let x = 0; x < side; x++) {
      const dx = x + 0.5 - centre;
      const dy = y + 0.5 - centre;
      const distance = Math.hypot(dx, dy);
      if (distance < inner || distance > outer) continue;
      const angle = (Math.atan2(dy, dx) + 2 * Math.PI) % (2 * Math.PI);
      if (Math.floor(angle / segment) % 2 !== 0) continue;
      const i = (y * side + x) * 4;
      data[i] = r;
      data[i + 1] = g;
      data[i + 2] = b;
      data[i + 3] = 255;
    }
  }
  return { width: side, height: side, data };
}
