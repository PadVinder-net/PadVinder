import type { DrainCheckOutcome } from "@padvinder/contracts";

export const FIELD_QUEUE_DB = "padvinder-field-queue";
export const FIELD_QUEUE_DB_VERSION = 1;

export type FieldWriteKind =
  | "round.start"
  | "round.stop"
  | "drainCheck.create"
  | "drainCheck.change"
  | "drainCheck.remove";

// Storage format, version 1. A service worker must be able to send an item with `fetch` alone.
export type FieldQueueItem = {
  /** A UUIDv7 made when queued: the queue's order. */
  id: string;
  format: 1;
  accountId: string;
  kind: FieldWriteKind;
  /** `path` is under /api, for example "/api/drain-checks". */
  request: { method: "POST" | "PATCH" | "DELETE"; path: string; body: unknown | null };
  subject: {
    roundId?: string;
    checkId?: string;
    drainId?: string;
    municipalId?: string;
    transectName?: string;
    outcome?: DrainCheckOutcome;
  };
  queuedAt: string;
  state: "waiting" | "refused";
  attempts: number;
  refusal: { status: number; code: string | null } | null;
};
