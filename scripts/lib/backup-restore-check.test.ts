import { describe, expect, test } from "vitest";
import {
  evaluateRestore,
  formatReport,
  newestNightly,
  RUN_STEP_FAILURES,
} from "./backup-restore-check.ts";

const NOW = new Date("2027-03-12T05:23:00Z");
const hoursBefore = (hours: number, seconds = 0) =>
  new Date(NOW.getTime() - hours * 3_600_000 - seconds * 1000);
const key = (time: string, reason: string, environment = "production") =>
  `${environment}/${time}-${reason}.dump.age`;

const passing = {
  newest: { takenAt: hoursBefore(2) },
  now: NOW,
  restore: { ok: true, tables: 42, errorLines: 0 },
  backupMigrations: ["a", "b", "c"],
  repositoryMigrations: ["a", "b", "c"],
  counts: { organizations: 2, users: 9, species: 17 },
};

describe("newestNightly", () => {
  test("picks the newest nightly object of the environment", () => {
    const objects = [
      { key: key("20270310T020000Z", "nightly"), size: 10 },
      { key: key("20270311T020000Z", "nightly"), size: 11 },
      { key: key("20270309T020000Z", "nightly"), size: 9 },
      { key: key("20270312T020000Z", "nightly", "staging"), size: 12 },
      { key: "production/notes.txt", size: 1 },
    ];
    expect(newestNightly(objects, "production")).toEqual({
      key: key("20270311T020000Z", "nightly"),
      takenAt: new Date("2027-03-11T02:00:00Z"),
      size: 11,
    });
  });

  test("a recent deploy backup does not hide an old nightly one", () => {
    const objects = [
      { key: key("20270311T022300Z", "nightly"), size: 10 },
      { key: key("20270312T042300Z", "deploy"), size: 11 },
      { key: key("20270312T050000Z", "manual"), size: 12 },
    ];
    const newest = newestNightly(objects, "production");
    expect(newest?.takenAt).toEqual(hoursBefore(27));

    const result = evaluateRestore({ ...passing, newest });
    expect(result).toEqual({ ok: false, failures: ["no nightly backup in the last 26 hours"] });
  });

  test("only deploy and manual backups: none", () => {
    const objects = [
      { key: key("20270312T042300Z", "deploy"), size: 11 },
      { key: key("20270312T050000Z", "manual"), size: 12 },
    ];
    expect(newestNightly(objects, "production")).toBeNull();
    expect(evaluateRestore({ ...passing, newest: null }).failures).toEqual([
      "no nightly backup in the last 26 hours",
    ]);
  });
});

describe("evaluateRestore", () => {
  test("a fresh, complete restore passes", () => {
    expect(evaluateRestore(passing)).toEqual({ ok: true, failures: [] });
  });

  test("exactly 26 hours passes, 26 hours and 1 second fails", () => {
    expect(evaluateRestore({ ...passing, newest: { takenAt: hoursBefore(26) } }).ok).toBe(true);
    expect(evaluateRestore({ ...passing, newest: { takenAt: hoursBefore(26, 1) } })).toEqual({
      ok: false,
      failures: ["no nightly backup in the last 26 hours"],
    });
  });

  test("the backup's migrations may be a prefix of the repository's, nothing else", () => {
    const withBackup = (backupMigrations: string[]) =>
      evaluateRestore({ ...passing, backupMigrations, repositoryMigrations: ["a", "b", "c"] });
    expect(withBackup(["a", "b"]).ok).toBe(true);
    expect(withBackup(["a", "b", "c"]).ok).toBe(true);
    for (const backup of [["a", "c"], ["a", "b", "c", "d"], ["b", "a"], []]) {
      expect(withBackup(backup)).toEqual({
        ok: false,
        failures: ["the backup's migrations are not those of the repository"],
      });
    }
  });

  test("each empty table fails by name", () => {
    expect(
      evaluateRestore({ ...passing, counts: { organizations: 0, users: 0, species: 0 } }).failures,
    ).toEqual(["organizations is empty", "users is empty", "species is empty"]);
    expect(
      evaluateRestore({ ...passing, counts: { organizations: 1, users: 0, species: 3 } }).failures,
    ).toEqual(["users is empty"]);
  });

  test("a failed restore fails without the checks on its contents", () => {
    const result = evaluateRestore({
      ...passing,
      restore: { ok: false, tables: 0, errorLines: 3 },
      backupMigrations: [],
      counts: { organizations: 0, users: 0, species: 0 },
    });
    expect(result).toEqual({ ok: false, failures: ["the restore failed"] });
  });

  test("a server older than the backup's fails with both versions", () => {
    const restore = {
      ok: false,
      tables: 0,
      errorLines: 0,
      refused: "server_too_old" as const,
      backupServerVersion: "18.7",
      targetServerVersion: "18.1",
    };
    const result = evaluateRestore({
      ...passing,
      restore,
      backupMigrations: [],
      counts: { organizations: 0, users: 0, species: 0 },
    });
    expect(result).toEqual({
      ok: false,
      failures: ["the restore database runs PostgreSQL 18.1, older than the backup's 18.7"],
    });
    expect(
      formatReport({ newest: { takenAt: NOW, size: 2048 }, restore, result }).slice(-2),
    ).toEqual([
      "Failed: the restore database runs PostgreSQL 18.1, older than the backup's 18.7",
      "FAIL",
    ]);
  });

  test("an old backup that restores fails on its age only", () => {
    const result = evaluateRestore({ ...passing, newest: { takenAt: hoursBefore(30) } });
    expect(result.failures).toEqual(["no nightly backup in the last 26 hours"]);
  });
});

describe("formatReport", () => {
  test("holds only the time, size, table count, error lines, failures and the outcome", () => {
    const lines = formatReport({
      newest: { takenAt: new Date("2027-03-12T02:00:00Z"), size: 123_456_789 },
      restore: { ok: true, tables: 42, errorLines: 0 },
      result: { ok: false, failures: ["species is empty"] },
    });
    expect(lines).toEqual([
      "Backup taken at: 2027-03-12T02:00:00Z",
      "Backup size: 123456789 bytes",
      "Restored tables: 42",
      "pg_restore error lines: 0",
      "Failed: species is empty",
      "FAIL",
    ]);
  });

  test("a pass", () => {
    const lines = formatReport({
      newest: { takenAt: new Date("2027-03-12T02:00:00Z"), size: 2048 },
      restore: { ok: true, tables: 42, errorLines: 0 },
      result: { ok: true, failures: [] },
    });
    expect(lines).toEqual([
      "Backup taken at: 2027-03-12T02:00:00Z",
      "Backup size: 2048 bytes",
      "Restored tables: 42",
      "pg_restore error lines: 0",
      "PASS",
    ]);
  });

  test("a run that stopped before the restore", () => {
    expect(
      formatReport({
        newest: null,
        restore: null,
        result: { ok: false, failures: ["no nightly backup in the last 26 hours"] },
      }),
    ).toEqual(["Backup taken at: none", "Failed: no nightly backup in the last 26 hours", "FAIL"]);
    expect(
      formatReport({
        newest: { takenAt: new Date("2027-03-12T02:00:00Z"), size: 2048 },
        restore: null,
        result: { ok: false, failures: [RUN_STEP_FAILURES.decrypt] },
      }),
    ).toEqual([
      "Backup taken at: 2027-03-12T02:00:00Z",
      "Backup size: 2048 bytes",
      "Failed: decrypting the backup failed",
      "FAIL",
    ]);
  });
});
