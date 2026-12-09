import { membersFixture, membersWithContactFixture } from "@padvinder/contracts/fixtures";
import { expect, test } from "vitest";
import {
  lacksSafetyClearance,
  safetyClearanceDone,
  safetyClearanceLine,
  safetyClearanceSeason,
  safetyClearanceSummary,
  showsSafetyClearance,
} from "./safety-clearance";

const clearance = { season: 2027, passedAt: "2027-01-04T23:30:00Z" };

test("the day is the Amsterdam day, and the season is named", () => {
  expect(safetyClearanceDone(clearance)).toBe("Gedaan op 5 januari 2027");
  expect(safetyClearanceSeason(clearance)).toBe("Seizoen 2027");
  expect(safetyClearanceSummary(clearance)).toBe("Gedaan op 5 januari 2027 (seizoen 2027)");
  expect(safetyClearanceLine(clearance)).toBe(
    "Veiligheidstoets gedaan op 5 januari 2027 (seizoen 2027)",
  );
  expect(safetyClearanceLine(null)).toBe("Veiligheidstoets nog niet gedaan");
});

test("only a list with the field shows it, and only null lacks it", () => {
  expect(showsSafetyClearance(membersFixture)).toBe(false);
  expect(showsSafetyClearance(membersWithContactFixture)).toBe(true);
  expect(membersFixture.some(lacksSafetyClearance)).toBe(false);
  expect(membersWithContactFixture.filter(lacksSafetyClearance).length).toBeGreaterThan(0);
});
