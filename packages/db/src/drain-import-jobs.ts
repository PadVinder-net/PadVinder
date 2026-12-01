import { z } from "zod";
import type { DbTransaction } from "./client";

/** A job that prepares a drain import: the ID only, nothing else. Strict. */
export const drainImportJobSchema = z.strictObject({ drainImportId: z.uuid() });

export type DrainImportJob = z.infer<typeof drainImportJobSchema>;

/**
 * Queues the preparation of an import in the transaction that stores it, like `queueMail`, so the
 * job exists exactly when the import was committed.
 */
export type QueueDrainImport = (tx: DbTransaction, job: DrainImportJob) => Promise<void>;
