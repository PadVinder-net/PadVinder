import {
  generateHybridIdentity,
  generateX25519Identity,
  identityToRecipient,
} from "age-encryption";
import { describe, expect, it } from "vitest";
import { BACKUP_SETTING_NAMES, isAgeRecipient, readBackupSettings } from "./settings";

const recipient = identityToRecipient(await generateX25519Identity());
const hybridRecipient = identityToRecipient(await generateHybridIdentity());

const valid = {
  BACKUP_S3_ENDPOINT: "https://s3.example.test",
  BACKUP_S3_REGION: "eu-test-001",
  BACKUP_S3_BUCKET: "backup-bucket-test",
  BACKUP_S3_ACCESS_KEY_ID: "key-id-test",
  BACKUP_S3_SECRET_ACCESS_KEY: "secret-test",
  BACKUP_AGE_RECIPIENT: await recipient,
};

describe("readBackupSettings", () => {
  it("none of the six set is off, empty strings count as unset", () => {
    expect(readBackupSettings({})).toEqual({ status: "off" });
    expect(readBackupSettings({ BACKUP_S3_BUCKET: "" })).toEqual({ status: "off" });
  });

  it("all six valid is on", () => {
    expect(readBackupSettings(valid)).toEqual({
      status: "on",
      settings: {
        endpoint: "https://s3.example.test",
        region: "eu-test-001",
        bucket: "backup-bucket-test",
        accessKeyId: "key-id-test",
        secretAccessKey: "secret-test",
        ageRecipient: valid.BACKUP_AGE_RECIPIENT,
      },
    });
    expect(BACKUP_SETTING_NAMES).toEqual(Object.keys(valid));
  });

  it("a bucket name with upper case is valid, as B2 allows it", () => {
    const result = readBackupSettings({ ...valid, BACKUP_S3_BUCKET: "Backup-Bucket-Test" });
    expect(result.status).toBe("on");
  });

  it("some set is incomplete and names the missing ones", () => {
    const { BACKUP_S3_REGION: _r, BACKUP_AGE_RECIPIENT: _a, ...rest } = valid;
    expect(readBackupSettings(rest)).toEqual({
      status: "incomplete",
      problems: ["BACKUP_S3_REGION: missing", "BACKUP_AGE_RECIPIENT: missing"],
    });
  });

  it("a bad value is incomplete and names it, never the value", async () => {
    const bad = [
      ["BACKUP_S3_ENDPOINT", "http://s3.example.test"],
      ["BACKUP_S3_ENDPOINT", "https://s3.example.test/path"],
      ["BACKUP_S3_ENDPOINT", "https://s3.example.test/?a=1"],
      ["BACKUP_AGE_RECIPIENT", await hybridRecipient],
      ["BACKUP_AGE_RECIPIENT", "AGE-SECRET-KEY-1QQQQQQQQQQQQQQ"],
    ] as const;
    for (const [name, value] of bad) {
      const result = readBackupSettings({ ...valid, [name]: value });
      expect(result.status).toBe("incomplete");
      expect(JSON.stringify(result)).toContain(name);
      expect(JSON.stringify(result)).not.toContain(value);
    }
  });
});

describe("isAgeRecipient", () => {
  it("accepts X25519 and refuses the rest", async () => {
    expect(isAgeRecipient(valid.BACKUP_AGE_RECIPIENT)).toBe(true);
    expect(isAgeRecipient(await hybridRecipient)).toBe(false);
    expect(isAgeRecipient(valid.BACKUP_AGE_RECIPIENT.toUpperCase())).toBe(false);
    expect(isAgeRecipient(valid.BACKUP_AGE_RECIPIENT.slice(0, -1))).toBe(false);
  });
});
