import { describe, expect, it } from "vitest";
import { backupKeyTime, backupObjectKey, parseBackupObjectKey } from "./object-key";

describe("backupObjectKey", () => {
  const takenAt = new Date("2027-03-12T02:00:00.123Z");

  it("names the environment, the UTC time and the reason", () => {
    expect(backupObjectKey("production", takenAt, "nightly")).toBe(
      "production/20270312T020000Z-nightly.dump.age",
    );
    expect(backupKeyTime(takenAt)).toBe("20270312T020000Z");
  });

  it("round-trips through parseBackupObjectKey, to the second", () => {
    expect(parseBackupObjectKey(backupObjectKey("staging", takenAt, "deploy"))).toEqual({
      environment: "staging",
      takenAt: new Date("2027-03-12T02:00:00Z"),
      reason: "deploy",
    });
  });

  it("returns null for keys it did not make", () => {
    expect(parseBackupObjectKey("production/20270312T020000Z-weekly.dump.age")).toBeNull();
    expect(parseBackupObjectKey("production/x.dump")).toBeNull();
    expect(parseBackupObjectKey("20270312T020000Z-nightly.dump.age")).toBeNull();
  });
});
