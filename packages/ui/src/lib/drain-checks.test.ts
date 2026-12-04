import type { DrainCheckStatus } from "@padvinder/contracts";
import { expect, test } from "vitest";
import {
  ageText,
  checkPersonText,
  checkResultText,
  drainCheckOutcomeLabel,
  drainStatusLabel,
  failedAttemptText,
  failureReasonLabel,
  lastAttemptText,
  lastCheckAgeText,
  lastCheckText,
  routeStatusLabel,
  runningRoundText,
} from "./drain-checks";

const now = new Date("2027-03-10T12:00:00+01:00");

test("status labels", () => {
  expect(drainStatusLabel("recentlyChecked")).toBe("Net gecontroleerd");
  expect(drainStatusLabel("canRecheck")).toBe("Kan weer");
  expect(drainStatusLabel("due")).toBe("Aan de beurt");
  expect(routeStatusLabel("recentlyChecked")).toBe("Net gecontroleerd");
  expect(routeStatusLabel("canRecheck")).toBe("Kan weer");
  expect(routeStatusLabel("due")).toBe("Aan de beurt");
  expect(routeStatusLabel("beingWalked")).toBe("Wordt nu gelopen");
});

test("failure reason labels", () => {
  expect(failureReasonLabel("car_on_drain")).toBe("Auto op de put");
  expect(failureReasonLabel("grate_stuck")).toBe("Rooster zit vast");
  expect(failureReasonLabel("traffic")).toBe("Te druk verkeer");
  expect(failureReasonLabel("water_or_leaves")).toBe("Vol water of blad");
  expect(failureReasonLabel("other")).toBe("Anders");
});

test("ageText counts Amsterdam days", () => {
  expect(ageText("2027-03-10T00:01:00+01:00", now)).toBe("vandaag");
  expect(ageText("2027-03-09T23:59:00+01:00", now)).toBe("gisteren");
  expect(ageText("2027-03-07T12:00:00+01:00", now)).toBe("3 dagen geleden");
});

test("ageText across the change to winter time", () => {
  // 2026-10-25 is the day the clocks go back; 25 hours long.
  const later = new Date("2026-10-26T00:30:00+01:00");
  expect(ageText("2026-10-25T23:59:00+01:00", later)).toBe("gisteren");
  expect(ageText("2026-10-25T00:01:00+02:00", later)).toBe("gisteren");
  expect(ageText("2026-10-24T23:59:00+02:00", later)).toBe("2 dagen geleden");
});

test("lastCheckText", () => {
  expect(lastCheckText(null, now)).toBe("Nog niet gecontroleerd");
  expect(lastCheckText("2027-03-09T10:00:00+01:00", now)).toBe("Laatste controle gisteren");
});

test("lastCheckAgeText", () => {
  expect(lastCheckAgeText(null, now)).toBe("Nog niet");
  expect(lastCheckAgeText("2027-03-09T10:00:00+01:00", now)).toBe("gisteren");
});

const status = (over: Partial<DrainCheckStatus>): DrainCheckStatus => ({
  status: "due",
  lastCheckedAt: null,
  lastAttempt: null,
  failedThreeTimes: false,
  ...over,
});

test("lastAttemptText names a newer failed attempt", () => {
  expect(
    lastAttemptText(
      status({
        lastCheckedAt: "2027-03-01T10:00:00+01:00",
        lastAttempt: {
          observedAt: "2027-03-09T10:00:00+01:00",
          outcome: "failed",
          failureReason: "car_on_drain",
        },
      }),
      now,
    ),
  ).toBe("Laatste poging: niet gelukt (auto op de put), gisteren");
  expect(
    lastAttemptText(
      status({
        lastAttempt: {
          observedAt: "2027-03-10T10:00:00+01:00",
          outcome: "failed",
          failureReason: "other",
        },
      }),
      now,
    ),
  ).toBe("Laatste poging: niet gelukt (anders), vandaag");
});

test("lastAttemptText is null when a later check succeeded or there is no failure", () => {
  expect(
    lastAttemptText(
      status({
        lastCheckedAt: "2027-03-09T12:00:00+01:00",
        lastAttempt: {
          observedAt: "2027-03-09T10:00:00+01:00",
          outcome: "failed",
          failureReason: "traffic",
        },
      }),
      now,
    ),
  ).toBeNull();
  expect(lastAttemptText(status({}), now)).toBeNull();
  expect(
    lastAttemptText(
      status({
        lastAttempt: {
          observedAt: "2027-03-09T10:00:00+01:00",
          outcome: "empty",
          failureReason: null,
        },
      }),
      now,
    ),
  ).toBeNull();
});

const animal = (condition: "alive" | "dead", count: number, other = "x") =>
  ({ kind: "other", otherName: other, condition, count }) as const;

test("checkResultText", () => {
  expect(checkResultText({ outcome: "empty", failureReason: null, animals: [] })).toBe("Leeg");
  expect(
    checkResultText({
      outcome: "animals",
      failureReason: null,
      animals: [animal("alive", 2, "a"), animal("dead", 1, "b"), animal("alive", 3, "c")],
    }),
  ).toBe("5 levend, 1 dood");
  expect(
    checkResultText({ outcome: "animals", failureReason: null, animals: [animal("alive", 2)] }),
  ).toBe("2 levend");
  expect(
    checkResultText({ outcome: "animals", failureReason: null, animals: [animal("dead", 4)] }),
  ).toBe("4 dood");
  expect(checkResultText({ outcome: "failed", failureReason: "car_on_drain", animals: [] })).toBe(
    "Niet gelukt: auto op de put",
  );
});

test("checkPersonText", () => {
  expect(checkPersonText({ kind: "named", name: "Noor" })).toBe("Noor");
  expect(checkPersonText({ kind: "memberOf", workingGroupName: "Noord" })).toBe(
    "Een lid van Noord",
  );
  expect(checkPersonText({ kind: "organizationAdmin" })).toBe("Een beheerder");
  expect(checkPersonText({ kind: "formerMember" })).toBe("Voormalig lid");
  expect(checkPersonText({ kind: "deletedAccount" })).toBe("Verwijderd account");
});

test("failedAttemptText is the newer failed attempt without its label, for a table cell", () => {
  const failed = status({
    lastCheckedAt: "2027-03-01T10:00:00+01:00",
    lastAttempt: {
      observedAt: "2027-03-09T10:00:00+01:00",
      outcome: "failed",
      failureReason: "grate_stuck",
    },
  });
  expect(failedAttemptText(failed, now)).toBe("Niet gelukt (rooster zit vast), gisteren");
  expect(lastAttemptText(failed, now)).toBe(
    "Laatste poging: niet gelukt (rooster zit vast), gisteren",
  );
  expect(failedAttemptText(status({}), now)).toBeNull();
});

test("checkResultText takes animals with only a condition and a count", () => {
  expect(
    checkResultText({
      outcome: "animals",
      failureReason: null,
      animals: [
        { condition: "alive", count: 2 },
        { condition: "dead", count: 1 },
      ],
    }),
  ).toBe("2 levend, 1 dood");
});

test("runningRoundText names the walker in a sentence, and when they started", () => {
  const startedAt = "2027-03-10T20:15:00+01:00";
  expect(runningRoundText({ person: { kind: "named", name: "Sanne Bakker" }, startedAt })).toBe(
    "Wordt nu gelopen door Sanne Bakker, sinds 10-03-2027, 20:15:00",
  );
  expect(
    runningRoundText({ person: { kind: "memberOf", workingGroupName: "Zuid" }, startedAt }),
  ).toBe("Wordt nu gelopen door een lid van Zuid, sinds 10-03-2027, 20:15:00");
  expect(runningRoundText({ person: { kind: "organizationAdmin" }, startedAt })).toBe(
    "Wordt nu gelopen door een beheerder, sinds 10-03-2027, 20:15:00",
  );
});

test("drainCheckOutcomeLabel names the three outcomes as on the buttons", () => {
  expect(drainCheckOutcomeLabel("animals")).toBe("Dieren");
  expect(drainCheckOutcomeLabel("empty")).toBe("Leeg");
  expect(drainCheckOutcomeLabel("failed")).toBe("Niet gelukt");
});
