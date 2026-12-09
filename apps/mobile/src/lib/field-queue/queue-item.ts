import type { DrainCheckOutcome } from "@padvinder/contracts";

export const FIELD_QUEUE_DB = "padvinder-field-queue";
export const FIELD_QUEUE_DB_VERSION = 2;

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

/** How long the kept log holds a copy after the server's answer. */
export const KEEP_SENT_DAYS = 14;

// Storage format, version 1 of the kept log: a request the server accepted, kept for a replay
// after a restore. Key `id`: the queue item's ID, or the clearance's own ID.
export type SentCopy = {
  id: string;
  format: 1;
  accountId: string;
  kind: FieldWriteKind | "safetyClearance.pass";
  request: FieldQueueItem["request"];
  queuedAt: string;
  /** The server's `Date` header, or the phone's time when the answer had none. */
  answeredAt: string;
};

/** The last restore this account's phone has seen; `null` when there was none. */
export type RestoreMarker = { accountId: string; dataRestoreId: string | null };
