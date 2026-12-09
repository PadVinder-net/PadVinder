// The checks of the weekly restore test (`scripts/backup-restore-test.ts`) and the lines it prints.
// Its log is public: a line holds only the backup's time and size, the number of restored tables,
// the number of `pg_restore` error lines, a failure from the fixed set below (a refusal for an old
// server adds both PostgreSQL versions), and PASS or FAIL.
// Plain Node.js: the imports are leaf modules.
import { parseBackupObjectKey } from "../../apps/worker/src/backup/object-key.ts";
import type { RestoreReport } from "./pg-restore.ts";

// The design's limit: the nightly backup runs at 03:00, so a day plus slack.
const MAX_AGE_MS = 26 * 3_600_000;

export const RESTORE_FAILURES = {
  noRecentNightly: "no nightly backup in the last 26 hours",
  restoreFailed: "the restore failed",
  migrations: "the backup's migrations are not those of the repository",
  organizations: "organizations is empty",
  users: "users is empty",
  species: "species is empty",
} as const;

/**
 * The failure of a restore refused for an old server. The versions are digits made by
 * `formatVersion`, not text from the dump.
 */
export function serverTooOldFailure(restore: RestoreReport): string {
  return (
    `the restore database runs PostgreSQL ${restore.targetServerVersion ?? "unknown"}, ` +
    `older than the backup's ${restore.backupServerVersion ?? "unknown"}`
  );
}

/** What the run prints when a step throws; never the error itself. */
export const RUN_STEP_FAILURES = {
  settings: "a setting is missing",
  list: "listing the backups failed",
  download: "downloading the backup failed",
  decrypt: "decrypting the backup failed",
  image: "building the restore image failed",
  restore: "restoring the backup failed",
  read: "reading the restored database failed",
} as const;

export type RunStep = keyof typeof RUN_STEP_FAILURES;

export type NightlyBackup = { key: string; takenAt: Date; size: number };

/** The newest `nightly` object of `environment`; deploy and manual backups do not count. */
export function newestNightly(
  objects: ReadonlyArray<{ key: string; size: number }>,
  environment: string,
): NightlyBackup | null {
  let newest: NightlyBackup | null = null;
  for (const object of objects) {
    const parsed = parseBackupObjectKey(object.key);
    if (parsed?.environment !== environment || parsed.reason !== "nightly") continue;
    if (newest === null || parsed.takenAt > newest.takenAt) {
      newest = { key: object.key, takenAt: parsed.takenAt, size: object.size };
    }
  }
  return newest;
}

/** True when `backup` is `repository` or a beginning of it (a migration merged, not deployed). */
function isPrefix(backup: readonly string[], repository: readonly string[]): boolean {
  return (
    backup.length > 0 &&
    backup.length <= repository.length &&
    backup.every((name, index) => name === repository[index])
  );
}

export function evaluateRestore(input: {
  newest: { takenAt: Date } | null;
  now: Date;
  restore: RestoreReport;
  backupMigrations: string[];
  repositoryMigrations: string[];
  counts: { organizations: number; users: number; species: number };
}): { ok: boolean; failures: string[] } {
  const failures: string[] = [];
  if (input.newest === null || input.now.getTime() - input.newest.takenAt.getTime() > MAX_AGE_MS) {
    failures.push(RESTORE_FAILURES.noRecentNightly);
  }
  if (!input.restore.ok) {
    // Nothing was restored (one transaction): checks on the contents would only add noise.
    failures.push(
      input.restore.refused === "server_too_old"
        ? serverTooOldFailure(input.restore)
        : RESTORE_FAILURES.restoreFailed,
    );
  } else {
    if (!isPrefix(input.backupMigrations, input.repositoryMigrations)) {
      failures.push(RESTORE_FAILURES.migrations);
    }
    for (const table of ["organizations", "users", "species"] as const) {
      if (input.counts[table] === 0) failures.push(RESTORE_FAILURES[table]);
    }
  }
  return { ok: failures.length === 0, failures };
}

/** The only lines the weekly restore test prints. */
export function formatReport(input: {
  newest: { takenAt: Date; size: number } | null;
  restore: RestoreReport | null;
  result: { ok: boolean; failures: readonly string[] };
}): string[] {
  const lines: string[] = [];
  if (input.newest === null) {
    lines.push("Backup taken at: none");
  } else {
    lines.push(`Backup taken at: ${input.newest.takenAt.toISOString().replace(/\.\d+Z$/, "Z")}`);
    lines.push(`Backup size: ${input.newest.size} bytes`);
  }
  if (input.restore !== null) {
    lines.push(`Restored tables: ${input.restore.tables}`);
    lines.push(`pg_restore error lines: ${input.restore.errorLines}`);
  }
  for (const failure of input.result.failures) lines.push(`Failed: ${failure}`);
  lines.push(input.result.ok ? "PASS" : "FAIL");
  return lines;
}
