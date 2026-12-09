import { LOCK_NAME, type FieldQueueDeps } from "./field-queue";
import type { RestoreMarker, SentCopy } from "./queue-item";
import { classifyAnswer } from "./queue-outcome";
import type { FieldQueueStore } from "./queue-store";

/** A copy answered up to this long before the backup was taken is sent again. */
export const REPLAY_WINDOW_MS = 10 * 60_000;

type DataRestore = { id: string; backupTakenAt: string };

export type ReplayDecision = { kind: "store" } | { kind: "none" } | { kind: "replay"; since: Date };

/** The first sight of a restore (or of none) only stores it; a new restore replays. */
export function decideReplay(
  marker: RestoreMarker | undefined,
  dataRestore: DataRestore | null,
): ReplayDecision {
  const id = dataRestore?.id ?? null;
  if (!marker) return { kind: "store" };
  if (marker.dataRestoreId === id) return { kind: "none" };
  if (dataRestore === null) return { kind: "store" };
  return {
    kind: "replay",
    since: new Date(Date.parse(dataRestore.backupTakenAt) - REPLAY_WINDOW_MS),
  };
}

export function copiesToReplay(copies: SentCopy[], since: Date): SentCopy[] {
  return copies
    .filter((copy) => Date.parse(copy.answeredAt) > since.getTime())
    .sort((a, b) => compare(a.queuedAt, b.queuedAt) || compare(a.id, b.id));
}

function compare(a: string, b: string): number {
  if (a === b) return 0;
  return a < b ? -1 : 1;
}

/** Names codes only: a request's content never goes to Sentry. */
export class ReplayRefusedError extends Error {
  constructor(count: number, codes: Map<string, number>) {
    const named = [...codes].map(([code, n]) => `${code} ×${n}`).join(", ");
    super(`Replay after a restore: ${count} refused (${named})`);
    this.name = "ReplayRefusedError";
  }
}

export type ReplayDeps = {
  store: FieldQueueStore;
  send: FieldQueueDeps["send"];
  locks?: LockManager;
  /** True while the person has a round running: a replay then waits. */
  runningRound(): Promise<boolean>;
  report(error: Error): void;
  onProgress(progress: { checksLeft: number } | null): void;
  onLoggedOut(): void;
  /** Called as the queue's `onNetwork`: false when a send failed, true on any answer. */
  onNetwork?(online: boolean): void;
  /** True once the account's queue closed: then another account may hold the cookie. */
  stopped(): boolean;
};

export type ReplayResult = "stored" | "nothing" | "waiting" | "done" | "interrupted";

export type Replay = {
  run(accountId: string, dataRestore: DataRestore | null): Promise<ReplayResult>;
};

const isCheck = (copy: SentCopy) => copy.kind.startsWith("drainCheck.");

export function createReplay(deps: ReplayDeps): Replay {
  const { store } = deps;

  // Never writes to the queue's items: a refused copy is reported, not queued. The marker is
  // stored only after the last copy, so a cut-short replay starts again from the first.
  async function send(
    accountId: string,
    dataRestore: DataRestore,
    since: Date,
  ): Promise<ReplayResult> {
    const copies = copiesToReplay(await store.listSent(accountId), since);
    let checksLeft = copies.filter(isCheck).length;
    const refused = new Map<string, number>();
    let refusedCount = 0;
    deps.onProgress({ checksLeft });
    try {
      for (const copy of copies) {
        if (deps.stopped()) return "interrupted";
        let answer: Awaited<ReturnType<FieldQueueDeps["send"]>>;
        try {
          answer = await deps.send(copy.request);
        } catch {
          deps.onNetwork?.(false);
          return "interrupted";
        }
        deps.onNetwork?.(true);
        const result = classifyAnswer(answer.status, answer.code);
        switch (result) {
          case "done":
            break;
          case "refused": {
            const code = answer.code ?? `status ${answer.status}`;
            refused.set(code, (refused.get(code) ?? 0) + 1);
            refusedCount += 1;
            break;
          }
          case "retry":
            return "interrupted";
          case "loggedOut":
            deps.onLoggedOut();
            return "interrupted";
          default: {
            const unknown: never = result;
            throw new Error(`Unknown send result ${String(unknown)}`);
          }
        }
        if (isCheck(copy)) checksLeft -= 1;
        deps.onProgress({ checksLeft });
      }
      if (refusedCount > 0) deps.report(new ReplayRefusedError(refusedCount, refused));
      await store.putMarker({ accountId, dataRestoreId: dataRestore.id });
      return "done";
    } finally {
      deps.onProgress(null);
    }
  }

  async function decideAndSend(
    accountId: string,
    dataRestore: DataRestore | null,
  ): Promise<ReplayResult> {
    if (deps.stopped()) return "interrupted";
    const decision = decideReplay(await store.getMarker(accountId), dataRestore);
    if (decision.kind === "none") return "nothing";
    if (decision.kind === "store" || dataRestore === null) {
      await store.putMarker({ accountId, dataRestoreId: dataRestore?.id ?? null });
      return "stored";
    }
    if (await deps.runningRound()) return "waiting";
    return send(accountId, dataRestore, decision.since);
  }

  return {
    async run(accountId, dataRestore) {
      if (!deps.locks) return decideAndSend(accountId, dataRestore);
      // Looked at before the lock only to skip waiting for it; decided again inside it, as another
      // run may have replayed or a round may have started meanwhile.
      const decision = decideReplay(await store.getMarker(accountId), dataRestore);
      if (decision.kind === "none") return "nothing";
      if (decision.kind === "replay" && (await deps.runningRound())) return "waiting";
      // Without `ifAvailable`: the replay waits for a run of the queue to end.
      return deps.locks.request(LOCK_NAME, () => decideAndSend(accountId, dataRestore));
    },
  };
}
