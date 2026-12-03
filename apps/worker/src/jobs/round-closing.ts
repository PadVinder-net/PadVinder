import { closeIdleRounds, type Db } from "@padvinder/db";
import type { Logger } from "@padvinder/logging";
import { runJobInSpan } from "@padvinder/monitoring";
import type { PgBoss } from "pg-boss";

export const ROUND_CLOSING_QUEUE = "round-closing";

/** A run is only worth keeping for a short while; one hour keeps the job table small. */
export const ROUND_CLOSING_QUEUE_OPTIONS = { deleteAfterSeconds: 60 * 60 };

/**
 * Every five minutes, ends the rounds that had no activity for an hour, at their last activity.
 * Safe to call on every start: the queue and schedule are upserted.
 */
export async function registerRoundClosingJob(
  boss: PgBoss,
  deps: { db: Db; logger: Logger; now?: () => Date },
): Promise<void> {
  const { db, logger } = deps;
  const now = deps.now ?? (() => new Date());
  await boss.createQueue(ROUND_CLOSING_QUEUE, ROUND_CLOSING_QUEUE_OPTIONS);
  await boss.updateQueue(ROUND_CLOSING_QUEUE, ROUND_CLOSING_QUEUE_OPTIONS);
  // Day boundaries and schedules use Europe/Amsterdam, never the server's time zone.
  await boss.schedule(ROUND_CLOSING_QUEUE, "*/5 * * * *", null, { tz: "Europe/Amsterdam" });
  await boss.work(ROUND_CLOSING_QUEUE, async (jobs) => {
    for (const job of jobs) {
      const jobLogger = logger.child({ job: { name: job.name, id: job.id } });
      try {
        const closed = await runJobInSpan({ name: job.name, id: job.id }, () =>
          closeIdleRounds(db, now()),
        );
        if (closed > 0) jobLogger.info({ closed }, "Idle rounds closed");
      } catch (error) {
        jobLogger.error({ err: error }, "Closing idle rounds failed");
        throw error;
      }
    }
  });
}
