import { drainImportJobSchema, type DrainImportJob, type QueueDrainImport } from "@padvinder/db";
import { sql } from "drizzle-orm";
import { fromDrizzle, type PgBoss, type QueueOptions } from "pg-boss";

/** The pg-boss queue of the drain imports whose streets the worker fetches. */
export const DRAIN_IMPORT_QUEUE = "drain-import";

/**
 * A job that failed is tried 2 more times, a minute apart. A job that runs longer than half an
 * hour is given up. A finished job is gone within a day.
 */
export const DRAIN_IMPORT_QUEUE_OPTIONS = {
  retryLimit: 2,
  retryDelay: 60,
  expireInSeconds: 1800,
  deleteAfterSeconds: 86_400,
} satisfies QueueOptions;

/** Creates the queue with the options, and brings a queue that exists to them. Safe on every start. */
export async function ensureDrainImportQueue(
  boss: PgBoss,
  options: QueueOptions = DRAIN_IMPORT_QUEUE_OPTIONS,
): Promise<void> {
  // createQueue ignores its options for a queue that exists, so updateQueue applies them.
  await boss.createQueue(DRAIN_IMPORT_QUEUE, options);
  await boss.updateQueue(DRAIN_IMPORT_QUEUE, options);
}

/**
 * Queues a drain import job on the caller's transaction, so the job is committed or rolled back
 * with the import. `boss` must be started (see `createQueueMail`).
 */
export function createQueueDrainImport(boss: PgBoss): QueueDrainImport {
  return async (tx, job) => {
    const data = drainImportJobSchema.parse(job);
    await boss.send(DRAIN_IMPORT_QUEUE, data, { db: fromDrizzle(tx, sql) });
  };
}

/** For tests of the API: validates each job and keeps it, in the order it was queued. */
export function createMemoryDrainImportQueue(): {
  queueDrainImport: QueueDrainImport;
  jobs: DrainImportJob[];
} {
  const jobs: DrainImportJob[] = [];
  return {
    jobs,
    async queueDrainImport(_tx, job) {
      jobs.push(drainImportJobSchema.parse(job));
    },
  };
}
