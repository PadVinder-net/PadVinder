import { drainImportJobSchema, type DrainImportJob, type QueueDrainImport } from "@padvinder/db";
import { sql } from "drizzle-orm";
import { fromDrizzle, type PgBoss, type Queue } from "pg-boss";

type QueueOptions = Omit<Queue, "name">;

/** The pg-boss queue of the drain imports whose streets the worker fetches. */
export const DRAIN_IMPORT_QUEUE = "drain-import";

/**
 * Where a job lands after its last try, also when the worker died during that try and no handler
 * ran. The worker fails the import from there, so none stays `preparing` without a mail.
 */
export const DRAIN_IMPORT_DEAD_QUEUE = "drain-import-dead";

/**
 * A job that failed is tried 2 more times, a minute apart. A job that runs longer than half an
 * hour is given up and lands in the dead-letter queue, like one that failed its last try. A
 * finished job is gone within a day.
 */
export const DRAIN_IMPORT_QUEUE_OPTIONS = {
  deadLetter: DRAIN_IMPORT_DEAD_QUEUE,
  retryLimit: 2,
  retryDelay: 60,
  expireInSeconds: 1800,
  deleteAfterSeconds: 86_400,
} satisfies QueueOptions;

/** A dead job is kept for a week, so a person can look at it. */
export const DRAIN_IMPORT_DEAD_QUEUE_OPTIONS = {
  // A database blip in the dead handler must not lose the job.
  retryLimit: 2,
  retryDelay: 5,
  deleteAfterSeconds: 7 * 86_400,
} satisfies QueueOptions;

/**
 * Creates the dead-letter queue first (a queue must exist before another names it), then the
 * queue with the options, and brings queues that exist to them. Safe on every start.
 */
export async function ensureDrainImportQueue(
  boss: PgBoss,
  options: QueueOptions = DRAIN_IMPORT_QUEUE_OPTIONS,
): Promise<void> {
  await boss.createQueue(DRAIN_IMPORT_DEAD_QUEUE, DRAIN_IMPORT_DEAD_QUEUE_OPTIONS);
  await boss.updateQueue(DRAIN_IMPORT_DEAD_QUEUE, DRAIN_IMPORT_DEAD_QUEUE_OPTIONS);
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
