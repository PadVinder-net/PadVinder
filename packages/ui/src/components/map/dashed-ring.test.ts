import { expect, test } from "vitest";
import { dashedRingImage, MAP_IMAGE_IDS } from "./dashed-ring";

test("the image is square, transparent in the middle, coloured on a dash and empty in a gap", () => {
  const radius = 7;
  const width = 2;
  const pixelRatio = 2;
  const image = dashedRingImage({ color: "#ff0000", radius, width, dashes: 8, pixelRatio });
  const side = (2 * (radius + width) + 2) * pixelRatio;
  expect(image.width).toBe(side);
  expect(image.height).toBe(side);
  expect(image.data.length).toBe(side * side * 4);

  const centre = side / 2;
  const alphaAt = (angle: number, distance: number) => {
    const x = Math.floor(centre + Math.cos(angle) * distance * pixelRatio);
    const y = Math.floor(centre + Math.sin(angle) * distance * pixelRatio);
    return image.data[(y * side + x) * 4 + 3];
  };
  const segment = Math.PI / 8;
  expect(alphaAt(0, 0)).toBe(0);
  expect(alphaAt(segment / 2, radius)).toBe(255); // inside the first dash
  expect(alphaAt(segment * 1.5, radius)).toBe(0); // inside the first gap
  expect(alphaAt(segment * 2.5, radius)).toBe(255);
  expect(alphaAt(segment / 2, radius + width * 2)).toBe(0); // outside the ring
  const x = Math.floor(centre + Math.cos(segment / 2) * radius * pixelRatio);
  const y = Math.floor(centre + Math.sin(segment / 2) * radius * pixelRatio);
  expect(Array.from(image.data.slice((y * side + x) * 4, (y * side + x) * 4 + 3))).toEqual([
    255, 0, 0,
  ]);
});

test("the image ids are fixed", () => {
  expect(MAP_IMAGE_IDS).toEqual({
    ringDark: "padvinder-ring-dark",
    ringGrey: "padvinder-ring-grey",
    ringOrange: "padvinder-ring-orange",
  });
});
