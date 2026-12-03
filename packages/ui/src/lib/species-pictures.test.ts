import { officialSpeciesIds } from "@padvinder/contracts";
import { expect, test } from "vitest";
import { DRAIN_TYPE_INSTRUCTIONS } from "./drain-type-instructions";
import { speciesPicture } from "./species-pictures";

test("every species has a picture, also unknown ones", () => {
  expect(speciesPicture(officialSpeciesIds.gewonePad)).toBeTruthy();
  expect(speciesPicture(null)).toBe(speciesPicture(officialSpeciesIds.bruineKikker));
});

test("the provisional instructions have three steps and no video", () => {
  for (const type of ["kolk rond", "kolk 300x500"]) {
    expect(DRAIN_TYPE_INSTRUCTIONS[type]?.steps).toHaveLength(3);
    expect(DRAIN_TYPE_INSTRUCTIONS[type]?.video).toBeUndefined();
  }
});
