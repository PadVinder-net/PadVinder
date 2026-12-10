import { captureMonitorCheckIn, DEPLOYMENT_ENVIRONMENTS } from "@padvinder/monitoring";
import { createBackupCheckIns } from "../jobs/database-backup";
import { BACKUP_REASONS, type BackupReason } from "./object-key";
import { BackupError, runBackup } from "./run-backup";
import { BACKUP_SETTING_NAMES, readBackupSettings } from "./settings";
import { describeUnexpectedError, unexpectedErrorKind } from "./unexpected-error";

const USAGE = `Usage: backup.js --reason <${BACKUP_REASONS.join("|")}>`;
const NIGHTLY_JOB_ID = "backup-command";

function parseReason(argv: string[]): BackupReason | undefined {
  if (argv.length !== 2 || argv[0] !== "--reason") return undefined;
  return BACKUP_REASONS.find((reason) => reason === argv[1]);
}

function describeFailure(error: unknown): string {
  if (!(error instanceof BackupError)) {
    return `Backup failed (${describeUnexpectedError(unexpectedErrorKind(error))})`;
  }
  const parts: string[] = [];
  if (error.exitCode !== null) parts.push(`exit code ${error.exitCode}`);
  if (error.s3Status !== null) {
    parts.push(`S3 status ${error.s3Status}${error.s3Code ? `, ${error.s3Code}` : ""}`);
  }
  return `Backup failed at ${error.step}${parts.length > 0 ? ` (${parts.join(", ")})` : ""}`;
}

/** Makes one backup now. Exit code 0 on success, 1 on a failure or missing settings, 2 on misuse. */
export async function runBackupCommand(
  argv: string[],
  env: Record<string, string | undefined>,
  deps: {
    out(line: string): void;
    err(line: string): void;
    run?: typeof runBackup;
    checkIn?: typeof captureMonitorCheckIn;
  },
): Promise<number> {
  const reason = parseReason(argv);
  if (!reason) {
    deps.err(USAGE);
    return 2;
  }

  const environment = DEPLOYMENT_ENVIRONMENTS.find((name) => name === env.PADVINDER_ENVIRONMENT);
  const databaseUrl = env.DATABASE_URL || undefined;
  const parsed = readBackupSettings(env);
  const missing: string[] = [];
  const invalid: string[] = [];
  if (!databaseUrl) missing.push("DATABASE_URL");
  if (!environment) missing.push("PADVINDER_ENVIRONMENT");
  if (parsed.status === "off") missing.push(...BACKUP_SETTING_NAMES);
  else if (parsed.status === "incomplete") {
    for (const problem of parsed.problems) {
      const [name, kind] = problem.split(": ");
      (kind === "invalid" ? invalid : missing).push(name!);
    }
  }
  if (missing.length > 0) deps.err(`Set these environment variables: ${missing.join(", ")}`);
  if (invalid.length > 0) {
    deps.err(`These environment variables have a value that is not valid: ${invalid.join(", ")}`);
  }
  if (
    missing.length > 0 ||
    invalid.length > 0 ||
    parsed.status !== "on" ||
    !databaseUrl ||
    !environment
  ) {
    return 1;
  }

  const checkIns = createBackupCheckIns(
    reason === "nightly" ? environment : "development",
    deps.checkIn ?? captureMonitorCheckIn,
  );
  const startedAt = Date.now();
  checkIns.started(NIGHTLY_JOB_ID);
  try {
    const result = await (deps.run ?? runBackup)({
      databaseUrl,
      environment,
      reason,
      settings: parsed.settings,
    });
    checkIns.finished(NIGHTLY_JOB_ID, "ok", (Date.now() - startedAt) / 1000);
    deps.out(`Backup made: ${result.keyTime}, ${result.sizeBytes} bytes`);
    return 0;
  } catch (error) {
    checkIns.finished(NIGHTLY_JOB_ID, "error", (Date.now() - startedAt) / 1000);
    deps.err(describeFailure(error));
    return 1;
  }
}
