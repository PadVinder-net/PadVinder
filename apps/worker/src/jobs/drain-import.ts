import {
  buildDrainImportOverview,
  cellsAround,
  drainImportJobSchema,
  drainImportRows,
  expireDrainImports,
  failDrainImport,
  getDrainImport,
  markDrainImportStreetsReady,
  missingStreetCells,
  requestBoxes,
  storeStreetNetwork,
  STREET_MARGIN_M,
  type Db,
  type QueueMail,
} from "@padvinder/db";
import { collectLines, type CollectingLogger, type Logger } from "@padvinder/logging";
import {
  DRAIN_IMPORT_DEAD_QUEUE,
  DRAIN_IMPORT_QUEUE,
  DRAIN_IMPORT_QUEUE_OPTIONS,
  ensureDrainImportQueue,
} from "@padvinder/queues";
import { runJobInSpan } from "@padvinder/monitoring";
import { eq } from "drizzle-orm";
import type { JobWithMetadata, PgBoss } from "pg-boss";
import { OverpassUnavailableError, type OverpassClient } from "./overpass-client";

export const DRAIN_IMPORT_EXPIRY_QUEUE = "drain-import-expiry";
const DRAIN_IMPORT_EXPIRY_OPTIONS = { deleteAfterSeconds: 86_400 };

/** What lives as long as the worker; the `logger` is for lines outside a job. */
export type DrainImportDeps = {
  db: Db;
  overpass: OverpassClient;
  queueMail: QueueMail;
  logger: Logger;
};

/** The one logger of a job: every line carries `job` and `drainImportId`, and `lines()` is the log. */
const jobLogger = (deps: DrainImportDeps, job: { name: string; id: string }, id?: string) =>
  collectLines(deps.logger, { job: { name: job.name, id: job.id }, drainImportId: id });

/**
 * Fetches the streets around an import's drains that the street network lacks, one box at a time,
 * then builds the overview. When Overpass stays unavailable the import fails (and the failed mail
 * is queued, and the lines the job's logger wrote are kept as the import's error log). An import
 * that is no longer `preparing` is left alone. Logs hold counts, never a box or a coordinate; the
 * logger is the job's, so every line already carries the import ID.
 */
export async function runDrainImport(
  deps: DrainImportDeps,
  drainImportId: string,
  logger: CollectingLogger,
): Promise<"ready" | "failed" | "skipped"> {
  const { db, overpass, queueMail } = deps;
  const record = await getDrainImport(db, drainImportId);
  if (!record || record.status !== "preparing") {
    logger.info("Drain import is not preparing; skipped");
    return "skipped";
  }

  const rows = await db
    .select({ location: drainImportRows.location })
    .from(drainImportRows)
    .where(eq(drainImportRows.drainImportId, drainImportId));
  const cells = cellsAround(
    rows.map((row) => ({ longitude: row.location.x, latitude: row.location.y })),
    STREET_MARGIN_M,
  );
  const missing = await missingStreetCells(db, cells);
  const boxes = requestBoxes(missing);
  logger.info({ missingCells: missing.length, boxes: boxes.length }, "Fetching streets");

  try {
    for (const box of boxes) {
      const { response, source } = await overpass.fetchBox(box.bounds, logger);
      await storeStreetNetwork(db, { response, cells: box.cells, source });
    }
  } catch (error) {
    if (!(error instanceof OverpassUnavailableError)) throw error;
    // Logged first, so the stored log ends with why the import failed.
    logger.warn("Overpass stayed unavailable; the drain import failed");
    const outcome = await failDrainImport(db, drainImportId, {
      queueMail,
      errorLog: logger.lines(),
    });
    return outcome === "failed" ? "failed" : "skipped";
  }

  await markDrainImportStreetsReady(db, drainImportId);
  const outcome = await buildDrainImportOverview(db, drainImportId, { queueMail });
  logger.info({ outcome }, "Drain import overview built");
  return outcome;
}

type QueueJob = { name: string; id: string; data: unknown };

/** Runs one job of the drain import queue; on the last failed try it fails the import. */
export async function handleDrainImportJob(
  deps: DrainImportDeps,
  job: Pick<JobWithMetadata<unknown>, "name" | "id" | "data" | "retryCount" | "retryLimit">,
): Promise<void> {
  const parsed = drainImportJobSchema.safeParse(job.data);
  if (!parsed.success) {
    // Trying again would not make it valid.
    jobLogger(deps, job).error("A job in the drain import queue is not valid; dropped");
    return;
  }
  const { drainImportId } = parsed.data;
  const logger = jobLogger(deps, job, drainImportId);
  try {
    await runDrainImport(deps, drainImportId, logger);
  } catch (error) {
    if (job.retryCount >= job.retryLimit) {
      // The last try: tell the user instead of leaving the import preparing for ever. The error
      // is logged first, so it is the last line of the stored log.
      logger.error({ err: error }, "Drain import dropped after the last try");
      await failDrainImport(deps.db, drainImportId, {
        queueMail: deps.queueMail,
        errorLog: logger.lines(),
      }).catch((failError) => logger.error({ err: failError }, "Could not fail the drain import"));
    } else {
      logger.warn(
        { err: error, tryNumber: job.retryCount + 1 },
        "Drain import failed; it will be tried again",
      );
    }
    throw error;
  }
}

/**
 * A job in the dead-letter queue ran out of tries or was lost (the worker died, a deploy restart,
 * the 30 minute limit). Fails its import unless that is no longer `preparing`; idempotent.
 */
export async function handleDeadDrainImport(deps: DrainImportDeps, job: QueueJob): Promise<void> {
  const parsed = drainImportJobSchema.safeParse(job.data);
  if (!parsed.success) {
    jobLogger(deps, job).error("A dead job of the drain import queue is not valid; dropped");
    return;
  }
  const { drainImportId } = parsed.data;
  const bindings = { job: { name: job.name, id: job.id }, drainImportId };
  // There is no run to quote: the stored log is the line that the job died. It is made quietly,
  // so the error line reaches the worker's log (and Sentry) only when the import really failed.
  const stored = collectLines(deps.logger, bindings, { quiet: true });
  stored.error("A drain import job died; the drain import failed");
  const outcome = await failDrainImport(deps.db, drainImportId, {
    queueMail: deps.queueMail,
    errorLog: stored.lines(),
  });
  const logger = jobLogger(deps, job, drainImportId);
  if (outcome === "failed") logger.error("A drain import job died; the drain import failed");
  else logger.info("A dead drain import job found its import closed");
}

/**
 * Works the drain import queue one job at a time, and schedules the daily expiry of old
 * overviews. Safe to call on every start.
 */
export async function registerDrainImportJobs(
  boss: PgBoss,
  deps: DrainImportDeps & { queueOptions?: typeof DRAIN_IMPORT_QUEUE_OPTIONS },
): Promise<void> {
  const { db, logger } = deps;
  await ensureDrainImportQueue(boss, deps.queueOptions);

  await boss.work(
    DRAIN_IMPORT_QUEUE,
    { batchSize: 1, localConcurrency: 1, includeMetadata: true },
    async ([job]) => {
      if (job)
        await runJobInSpan({ name: job.name, id: job.id }, () => handleDrainImportJob(deps, job));
    },
  );

  await boss.work(DRAIN_IMPORT_DEAD_QUEUE, { batchSize: 1, localConcurrency: 1 }, async ([job]) => {
    if (job)
      await runJobInSpan({ name: job.name, id: job.id }, () => handleDeadDrainImport(deps, job));
  });

  await boss.createQueue(DRAIN_IMPORT_EXPIRY_QUEUE, DRAIN_IMPORT_EXPIRY_OPTIONS);
  await boss.updateQueue(DRAIN_IMPORT_EXPIRY_QUEUE, DRAIN_IMPORT_EXPIRY_OPTIONS);
  await boss.schedule(DRAIN_IMPORT_EXPIRY_QUEUE, "30 3 * * *", null, { tz: "Europe/Amsterdam" });
  await boss.work(DRAIN_IMPORT_EXPIRY_QUEUE, async (jobs) => {
    for (const job of jobs) {
      const expiryLogger = logger.child({ job: { name: job.name, id: job.id } });
      try {
        const expired = await expireDrainImports(db, new Date());
        expiryLogger.info({ expired }, "Old drain import overviews expired");
      } catch (error) {
        expiryLogger.error({ err: error }, "Expiring drain imports failed");
        throw error;
      }
    }
  });
  logger.info("Drain import and expiry queues registered");
}
