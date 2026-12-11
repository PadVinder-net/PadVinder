import { createDb, recordHeartbeat } from "@padvinder/db";
import type { Logger } from "@padvinder/logging";
import { createSmtpMailer } from "@padvinder/mail";
import { startProcessMetrics } from "@padvinder/monitoring";
import { createQueueMail } from "@padvinder/queues";
import { PgBoss } from "pg-boss";
import type { WorkerEnv } from "./env";
import { registerDrainImportJobs } from "./jobs/drain-import";
import type { readBackupSettings } from "./backup/settings";
import { BACKUP_QUEUE, checkPgDump, registerDatabaseBackupJob } from "./jobs/database-backup";
import { registerHeartbeatJob } from "./jobs/heartbeat";
import { registerMailJob } from "./jobs/mail";
import { createOverpassClient } from "./jobs/overpass-client";
import { registerRoundClosingJob } from "./jobs/round-closing";

export type RunningWorker = { stop(): Promise<void> };

/**
 * Failure mode at boot: register the job before the immediate heartbeat, and treat that first
 * heartbeat as non-fatal (the cron writes the next one). Any other startup failure is logged,
 * cleaned up and rethrown; the caller exits 1 so the service supervisor restarts the worker.
 */
export async function startWorker(
  env: WorkerEnv,
  logger: Logger,
  backup: ReturnType<typeof readBackupSettings> = { status: "off" },
  options: { processMetricsIntervalMs?: number } = {},
): Promise<RunningWorker> {
  const { db, pool } = createDb(env.DATABASE_URL, {
    onError: (error) => logger.error({ err: error }, "Database pool error"),
  });
  const stopProcessMetrics = startProcessMetrics({
    service: "worker",
    pool,
    ...(options.processMetricsIntervalMs ? { intervalMs: options.processMetricsIntervalMs } : {}),
  });
  const boss = new PgBoss(env.DATABASE_URL);
  boss.on("error", (error) => logger.error({ err: error }, "pg-boss error"));
  // The settings whole, so the mailer puts MAIL_SUBJECT_PREFIX before every subject, as in the API.
  const mailer = createSmtpMailer(env);

  let bossStarted = false;
  const stop = async () => {
    // First, so no sample reads the pool after it has ended.
    stopProcessMetrics();
    // A graceful stop lets a mail that is being sent finish first.
    if (bossStarted) await boss.stop({ graceful: true, timeout: 10_000 });
    mailer.close();
    await pool.end();
  };

  try {
    await boss.start();
    bossStarted = true;
    await registerHeartbeatJob(boss, db, logger);
    await registerMailJob(boss, { db, mailer, publicOrigin: env.PUBLIC_ORIGIN, logger });
    await registerDrainImportJobs(boss, {
      db,
      overpass: createOverpassClient({ endpoints: env.OVERPASS_ENDPOINTS }),
      queueMail: createQueueMail(boss),
      logger,
    });
    await registerRoundClosingJob(boss, { db, logger });
    // A backup setting never stops the worker: mails and round closing go on without the job.
    if (backup.status !== "on") {
      // A schedule from an earlier start would keep queueing jobs that nothing works.
      await boss.unschedule(BACKUP_QUEUE).catch(() => undefined);
    }
    if (backup.status === "incomplete") {
      logger.error({ problems: backup.problems }, "Backups are off: settings missing or invalid");
    } else if (backup.status === "on") {
      await registerDatabaseBackupJob(boss, {
        databaseUrl: env.DATABASE_URL,
        environment: env.PADVINDER_ENVIRONMENT,
        settings: backup.settings,
        logger,
      });
      void checkPgDump({ db, logger });
    }
  } catch (error) {
    logger.error({ err: error }, "Worker failed to start");
    await stop().catch((stopError) =>
      logger.error({ err: stopError }, "Cleanup after failed start failed"),
    );
    throw error;
  }

  try {
    await recordHeartbeat(db);
  } catch (error) {
    logger.warn({ err: error }, "Immediate heartbeat failed; the next scheduled one will record");
  }
  return { stop };
}
