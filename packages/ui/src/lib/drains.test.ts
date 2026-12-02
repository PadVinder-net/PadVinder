import type { DrainImportRow } from "@padvinder/contracts";
import { expect, test } from "vitest";
import {
  drainCountText,
  importChangeText,
  importConfirmText,
  sridLabel,
  streetText,
  transectsText,
} from "./drains";

test.each([
  ["Esdoornlaan", "14", "Esdoornlaan, bij 14"],
  ["Esdoornlaan", null, "Esdoornlaan"],
  [null, "14", "–"],
  [null, null, "–"],
])("streetText(%j, %j) is %j", (street, houseNumber, expected) =>
  expect(streetText(street, houseNumber)).toBe(expected),
);

test("drainCountText and transectsText", () => {
  expect(drainCountText(1)).toBe("1 put");
  expect(drainCountText(0)).toBe("0 putten");
  expect(drainCountText(24)).toBe("24 putten");
  expect(transectsText([])).toBe("geen");
  expect(transectsText(["Noord", "Zuid"])).toBe("Noord, Zuid");
});

test("sridLabel", () => {
  expect(sridLabel(28992)).toBe("RD New (EPSG:28992)");
  expect(sridLabel(4326)).toBe("WGS84 (EPSG:4326)");
  expect(sridLabel(4258)).toBe("ETRS89 (EPSG:4258)");
});

test.each([
  [{ change: "new", farFromStreet: false }, "Nieuw"],
  [{ change: "new", farFromStreet: true }, "Nieuw · ver van een straat"],
  [
    {
      change: "changed",
      typeChanged: true,
      typeFrom: "kolk 300x500",
      typeTo: "kolk rond",
      movedM: null,
    },
    "Type gewijzigd van kolk 300x500 naar kolk rond",
  ],
  [{ change: "changed", typeChanged: false, movedM: 4.2 }, "4 m verplaatst"],
  [
    { change: "changed", typeChanged: true, typeFrom: null, typeTo: "kolk rond", movedM: 0.6 },
    "Type gewijzigd van geen naar kolk rond · 1 m verplaatst",
  ],
  [{ change: "unchanged" }, "Ongewijzigd"],
  [{ change: "missing" }, "Niet meer in het bestand · blijft staan"],
])("importChangeText %j", (row, expected) =>
  expect(importChangeText({ noLongerAlong: [], ...row } as unknown as DrainImportRow)).toBe(
    expected,
  ),
);

test.each([
  [{ new: 18, changed: 3 }, "Er komen 18 nieuwe putten bij en 3 putten veranderen."],
  [{ new: 1, changed: 1 }, "Er komt 1 nieuwe put bij en 1 put verandert."],
  [{ new: 2, changed: 0 }, "Er komen 2 nieuwe putten bij."],
  [{ new: 0, changed: 1 }, "Er verandert 1 put."],
  [{ new: 0, changed: 3 }, "Er veranderen 3 putten."],
  [{ new: 0, changed: 0 }, "Er verandert niets aan de putten."],
])("importConfirmText %j", (counts, expected) => expect(importConfirmText(counts)).toBe(expected));

test("a moved drain names each transect it left", () =>
  expect(
    importChangeText({
      change: "changed",
      typeChanged: false,
      movedM: 4.2,
      noLongerAlong: [{ transectId: "t", name: "Esdoornlaan" }],
    } as unknown as DrainImportRow),
  ).toBe("4 m verplaatst · ligt niet meer langs traject Esdoornlaan"));
