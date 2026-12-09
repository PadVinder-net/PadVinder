import { officialSpeciesIds } from "@padvinder/contracts";
import { expect, test } from "vitest";
import { DRAIN_TYPE_INSTRUCTIONS } from "./drain-type-instructions";
import { speciesPicture } from "./species-pictures";

test("unknown species and species an admin added get the general picture", () => {
  expect(speciesPicture(null)).toBeTruthy();
  expect(speciesPicture("01a204b4-0000-7000-8000-000000000000")).toBe(speciesPicture(null));
});

test("every official species has its own photo", () => {
  expect(speciesPicture(officialSpeciesIds.gewonePad)).toMatch(/gewone-pad.*\.jpg/);
  expect(speciesPicture(officialSpeciesIds.bruineKikker)).toMatch(/bruine-kikker.*\.jpg/);
  expect(speciesPicture(officialSpeciesIds.groeneKikker)).toMatch(/groene-kikker.*\.jpg/);
  expect(speciesPicture(officialSpeciesIds.kamsalamander)).toMatch(/kamsalamander.*\.jpg/);
  expect(speciesPicture(officialSpeciesIds.kleineWatersalamander)).toMatch(
    /kleine-watersalamander.*\.jpg/,
  );
});

test("the provisional instructions have three steps and no video", () => {
  for (const type of ["kolk rond", "kolk 300x500"]) {
    expect(DRAIN_TYPE_INSTRUCTIONS[type]?.steps).toHaveLength(3);
    expect(DRAIN_TYPE_INSTRUCTIONS[type]?.video).toBeUndefined();
  }
});
