import { expect, test } from "vitest";
import {
  transectCountsText,
  transectLegendLabel,
  transectSubtitle,
  transectSubtitleParts,
} from "./transects";

test.each([
  [
    { kind: "drain", workingGroupName: "Noord", drainCount: 8, lengthM: 1100, active: true },
    "Puttenroute · Noord · 8 putten · 1,1 km · Actief ✓",
  ],
  [
    { kind: "drain", workingGroupName: "Noord", drainCount: 1, lengthM: 650, active: false },
    "Puttenroute · Noord · 1 put · 650 m · Actief ✗",
  ],
  [
    { kind: "regular", workingGroupName: "Zuid", drainCount: 0, lengthM: 2000, active: true },
    "Zuid · 0 putten · 2,0 km · Actief ✓",
  ],
] as const)("transectSubtitle %j", (input, expected) =>
  expect(transectSubtitle(input)).toBe(expected),
);

test("the parts leave out Actief", () =>
  expect(
    transectSubtitleParts({
      kind: "drain",
      workingGroupName: "Noord",
      drainCount: 8,
      lengthM: 1100,
    }),
  ).toBe("Puttenroute · Noord · 8 putten · 1,1 km"));

test("legend label and counts", () => {
  expect(transectLegendLabel("Rondje Noord", 1100)).toBe("Rondje Noord · 1,1 km");
  expect(transectCountsText(8, 1100)).toBe("8 putten · 1,1 km");
});
