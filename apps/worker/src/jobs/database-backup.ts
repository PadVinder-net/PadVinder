import { execFile } from "node:child_process";
import { serverMajorVersion, type Db } from "@padvinder/db";
import type { Logger } from "@padvinder/logging";
import {
  captureMonitorCheckIn,
  runJobInSpan,
  type DeploymentEnvironment,
  type MonitorConfig,
} from "@padvinder/monitoring";
import type { PgBoss } from "pg-boss";
import {
  BackupError,
  localPgClient,
  PG_DUMP_ARGS,
  runBackup,
  type PgClient,
} from "../backup/run-backup";
import type { BackupSettings } from "../backup/settings";
import { unexpectedErrorKind } from "../backup/unexpected-error";

export const BACKUP_QUEUE = "database-backup";

/** Retried once after 15 minutes; a run that hangs ends after 15 minutes and is retried. */
export const BACKUP_QUEUE_OPTIONS = {
  policy: "exclusive",
  retryLimit: 1,
  retryDelay: 900,
  retryBackoff: false,
  expireInSeconds: 900,
  deleteAfterSeconds: 604_800,
} as const;

export const BACKUP_MONITOR_SLUG = "database-backup";

export const BACKUP_MONITOR_CONFIG: MonitorConfig = {
  schedule: { type: "crontab", value: "0 3 * * *" },
  timezone: "Europe/Amsterdam",
  checkinMargin: 45,
  maxRuntime: 20,
};

export type BackupJobDeps = {
  databaseUrl: string;
  environment: DeploymentEnvironment;
  settings: BackupSettings;
  logger: Logger;
  checkIn?: typeof captureMonitorCheckIn;
  run?: typeof runBackup;
};

/**
 * Sentry Crons check-ins, on production only. The first attempt opens one and keeps its ID under
 * the job's ID; the retry closes the same one. After a worker restart in between, the retry
 * opens a new one and the old one times out.
 */
export function createBackupCheckIns(
  environment: DeploymentEnvironment,
  checkIn: typeof captureMonitorCheckIn,
): {
  started(jobId: string): void;
  finished(jobId: string, status: "ok" | "error", durationSeconds: number): void;
} {
  const open = new Map<string, string>();
  const active = environment === "production";
  return {
    started(jobId) {
      if (!active || open.has(jobId)) return;
      open.set(
        jobId,
        checkIn({ monitorSlug: BACKUP_MONITOR_SLUG, status: "in_progress" }, BACKUP_MONITOR_CONFIG),
      );
    },
    finished(jobId, status, durationSeconds) {
      if (!active) return;
      const checkInId = open.get(jobId);
      open.delete(jobId);
      checkIn(
        {
          ...(checkInId ? { checkInId } : {}),
          monitorSlug: BACKUP_MONITOR_SLUG,
          status,
          duration: durationSeconds,
        },
        BACKUP_MONITOR_CONFIG,
      );
    },
  };
}

/**
 * Every night at 03:00 (Europe/Amsterdam), makes one encrypted dump and uploads it. A failure is
 * logged as an error (a Sentry issue) and retried once; a check-in follows the last attempt.
 */
export async function registerDatabaseBackupJob(boss: PgBoss, deps: BackupJobDeps): Promise<void> {
  const { logger } = deps;
  const run = deps.run ?? runBackup;
  const checkIns = createBackupCheckIns(deps.environment, deps.checkIn ?? captureMonitorCheckIn);
  await boss.createQueue(BACKUP_QUEUE, BACKUP_QUEUE_OPTIONS);
  // The policy cannot change after creation.
  const { policy: _policy, ...updatable } = BACKUP_QUEUE_OPTIONS;
  await boss.updateQueue(BACKUP_QUEUE, updatable);
  await boss.schedule(BACKUP_QUEUE, "0 3 * * *", null, { tz: "Europe/Amsterdam" });
  await boss.work(BACKUP_QUEUE, { includeMetadata: true, batchSize: 1 }, async (jobs) => {
    for (const job of jobs) {
      const jobLogger = logger.child({ job: { name: job.name, id: job.id } });
      const startedAt = Date.now();
      checkIns.started(job.id);
      // Inside the job's span, so the error event carries the job's breadcrumbs.
      await runJobInSpan({ name: job.name, id: job.id }, async () => {
        try {
          const result = await run({
            databaseUrl: deps.databaseUrl,
            environment: deps.environment,
            reason: "nightly",
            settings: deps.settings,
            signal: job.signal,
          });
          jobLogger.info(
            {
              keyTime: result.keyTime,
              sizeBytes: result.sizeBytes,
              durationMs: result.durationMs,
              reason: "nightly",
            },
            "Backup made",
          );
          checkIns.finished(job.id, "ok", (Date.now() - startedAt) / 1000);
        } catch (error) {
          const fields =
            error instanceof BackupError
              ? {
                  step: error.step,
                  exitCode: error.exitCode,
                  s3Status: error.s3Status,
                  s3Code: error.s3Code,
                  stderrLength: error.stderrLength,
                }
              : { step: "unknown", ...unexpectedErrorKind(error) };
          jobLogger.error(
            { ...fields, attempt: job.retryCount + 1, willRetry: job.retryCount < job.retryLimit },
            "Backup failed",
          );
          if (job.retryCount >= job.retryLimit) {
            checkIns.finished(job.id, "error", (Date.now() - startedAt) / 1000);
          }
          // pg_dump's message and the S3 error can hold a setting; pg-boss stores what is thrown.
          throw new Error(`Backup failed at step ${fields.step}`);
        }
      });
    }
  });
}

const NO_CONNECTION = {
  PGHOST: "",
  PGPORT: "",
  PGUSER: "",
  PGPASSWORD: "",
  PGDATABASE: "",
};

// No server listens on this socket directory, so pg_dump stops at connecting: after it has
// checked its options, compression included.
const NO_SERVER = { ...NO_CONNECTION, PGHOST: "/nonexistent-padvinder-check" };

/** The stderr of a run that is expected to fail; read for a pattern, never logged. */
function stderrOf(command: { file: string; args: string[]; env: Record<string, string> }) {
  return new Promise<string>((resolve) => {
    execFile(
      command.file,
      command.args,
      { env: command.env, timeout: 10_000 },
      (_error, _stdout, stderr) => resolve(String(stderr)),
    );
  });
}

/**
 * Logs whether `pg_dump` exists, is at least as new as the server, and accepts the backup's
 * options (a build without the compression refuses them). Never throws.
 */
export async function checkPgDump(deps: {
  db: Db;
  logger: Logger;
  pgClient?: PgClient;
}): Promise<void> {
  const { logger } = deps;
  try {
    const command = (deps.pgClient ?? localPgClient)("pg_dump", ["--version"], NO_CONNECTION);
    const output = await new Promise<string>((resolve, reject) => {
      execFile(command.file, command.args, { env: command.env, timeout: 10_000 }, (error, stdout) =>
        error ? reject(error) : resolve(stdout),
      );
    });
    const match = /(\d+)(?:\.\d+)*/.exec(output.replace(/^.*\(PostgreSQL\)/, ""));
    if (!match) {
      logger.error("pg_dump gave a version that cannot be read");
      return;
    }
    const pgDumpVersion = match[0];
    const serverMajor = await serverMajorVersion(deps.db);
    if (Number(match[1]) < serverMajor) {
      logger.error({ pgDumpVersion, serverMajor }, "pg_dump is older than the database server");
      return;
    }
    const pgClient = deps.pgClient ?? localPgClient;
    const refusal = await stderrOf(
      pgClient("pg_dump", [...PG_DUMP_ARGS, "--schema-only"], NO_SERVER),
    );
    if (/compression/i.test(refusal)) {
      logger.error({ pgDumpVersion }, "pg_dump cannot compress the backup");
      return;
    }
    logger.info({ pgDumpVersion, serverMajor }, "pg_dump found");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      logger.error("pg_dump is missing");
    } else {
      logger.error({ code: (error as NodeJS.ErrnoException).code }, "pg_dump could not be checked");
    }
  }
}
