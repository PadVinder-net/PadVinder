import type { CreateDrainCheckRequest, StartRoundRequest } from "@padvinder/contracts";
import { stopRoundPath } from "./field-writes";
import { KEEP_SENT_DAYS, type FieldQueueItem } from "./queue-item";
import { classifyAnswer } from "./queue-outcome";
import type { FieldQueueStore } from "./queue-store";

export const LOCK_NAME = "padvinder-field-queue";

type Answer = {
  status: number;
  code: string | null;
  /** The server's `Date` header as ISO 8601; `null` when the answer had none. */
  answeredAt: string | null;
};

export type FieldQueueDeps = {
  store: FieldQueueStore;
  send(request: FieldQueueItem["request"]): Promise<Answer>;
  locks?: LockManager;
  onChange(): void;
  onDone(item: FieldQueueItem): void;
  onNetwork(ok: boolean): void;
  /** A 401: the app asks who is logged in, so an ended session leads to the login screen. */
  onLoggedOut(): void;
  setTimer?: typeof setTimeout;
};

export type FieldQueue = {
  /** Sends the account's items from now until `stop`; resolves when that first run has ended. */
  start(accountId: string): Promise<void>;
  stop(): void;
  enqueue(item: FieldQueueItem): Promise<void>;
  /** Resolves when the run it started or joined has ended. */
  kick(): Promise<void>;
  /** Deletes a refused item of the started account; rejects for a waiting one or another's. */
  remove(itemId: string): Promise<void>;
};

/** `attempts` counts the failed tries so far, so the first retry waits 2 seconds. */
export function nextDelayMs(attempts: number): number {
  return Math.min(30_000, 2_000 * 2 ** Math.max(0, attempts - 1));
}

let persistAsked = false;

export function createFieldQueue(deps: FieldQueueDeps): FieldQueue {
  const { store } = deps;
  const setTimer = deps.setTimer ?? setTimeout;
  let accountId: string | null = null;
  let session = 0;
  let scheduled: object | null = null;
  let running: Promise<void> | null = null;
  let again = false;

  function schedule(ms: number) {
    const token = {};
    scheduled = token;
    setTimer(() => {
      if (scheduled !== token) return;
      scheduled = null;
      void kick();
    }, ms);
  }

  // A kick after the run last read the list earns one more pass, also after a failed send: the
  // caller may know the connection is back. Only a kick sets `again`, so a failing send never
  // loops by itself.
  function kick(): Promise<void> {
    if (running) {
      again = true;
      return running;
    }
    running = (async () => {
      try {
        do {
          again = false;
          scheduled = null;
          await runLocked();
        } while (again);
      } finally {
        running = null;
      }
    })();
    return running;
  }

  async function runLocked(): Promise<void> {
    if (accountId === null) return;
    if (!deps.locks) return run();
    const ran = await deps.locks.request(LOCK_NAME, { ifAvailable: true }, async (lock) => {
      if (!lock) return false;
      await run();
      return true;
    });
    // Another tab is sending, maybe for another account: look again later.
    if (!ran) schedule(nextDelayMs(1));
  }

  async function run(): Promise<void> {
    const mine = session;
    const account = accountId;
    if (account === null) return;

    async function retryLater(item: FieldQueueItem) {
      await store.update(item.id, (current) => ({ ...current, attempts: current.attempts + 1 }));
      deps.onChange();
      if (session === mine) schedule(nextDelayMs(item.attempts + 1));
    }

    // The list is read again for every item, so an item enqueued during the run is sent in it.
    for (;;) {
      again = false;
      const items = await store.list(account);
      if (session !== mine) return;
      const next = items.find((item) => item.state === "waiting");
      if (!next) return;

      const refusedRounds = items
        .filter((item) => item.kind === "round.start" && item.state === "refused")
        .map((item) => (item.request.body as StartRoundRequest).id);
      if (await detachFromRefusedRound(next, refusedRounds)) {
        deps.onChange();
        continue;
      }

      let answer: Answer;
      try {
        answer = await deps.send(next.request);
      } catch {
        deps.onNetwork(false);
        return retryLater(next);
      }
      deps.onNetwork(true);

      const result = classifyAnswer(answer.status, answer.code);
      switch (result) {
        case "done":
          await store.complete(next.id, answer.answeredAt ?? new Date().toISOString());
          deps.onChange();
          await pruneKept(account);
          deps.onDone(next);
          break;
        case "refused":
          await refuse(next, answer);
          break;
        case "retry":
          return retryLater(next);
        case "loggedOut":
          deps.onLoggedOut();
          return;
        default: {
          const unknown: never = result;
          throw new Error(`Unknown send result ${String(unknown)}`);
        }
      }
      if (session !== mine) return;
    }
  }

  // Keeping copies is a side job: a failed prune must not stop the sending.
  async function pruneKept(account: string) {
    try {
      await store.pruneSent(account, new Date(Date.now() - KEEP_SENT_DAYS * 86_400_000));
    } catch {}
  }

  /**
   * A waiting item of a round whose start was refused: the check is sent without the round, the
   * stop is dropped, as the round does not exist on the server. True when the item was changed.
   */
  async function detachFromRefusedRound(
    item: FieldQueueItem,
    roundIds: string[],
  ): Promise<boolean> {
    const checkRoundId =
      item.kind === "drainCheck.create"
        ? (item.request.body as CreateDrainCheckRequest).roundId
        : null;
    if (checkRoundId !== null && roundIds.includes(checkRoundId)) {
      await store.update(item.id, (current) => ({
        ...current,
        request: {
          ...current.request,
          body: { ...(current.request.body as CreateDrainCheckRequest), roundId: null },
        },
      }));
      return true;
    }
    if (
      item.kind === "round.stop" &&
      roundIds.some((id) => item.request.path === stopRoundPath(id))
    ) {
      await store.delete(item.id);
      return true;
    }
    return false;
  }

  // The start is marked refused last: after a reload in between, it is sent again and this repeats.
  async function detachRound(start: FieldQueueItem) {
    if (start.kind !== "round.start") return;
    const roundId = (start.request.body as StartRoundRequest).id;
    for (const item of await store.list(start.accountId)) {
      if (item.state === "waiting") await detachFromRefusedRound(item, [roundId]);
    }
  }

  async function refuse(refused: FieldQueueItem, answer: Answer) {
    await detachRound(refused);
    await store.update(refused.id, (item) => ({
      ...item,
      state: "refused",
      refusal: { status: answer.status, code: answer.code },
    }));
    deps.onChange();
  }

  return {
    start(nextAccountId) {
      accountId = nextAccountId;
      session += 1;
      return kick();
    },
    stop() {
      accountId = null;
      session += 1;
      scheduled = null;
    },
    async enqueue(item) {
      if (!persistAsked) {
        persistAsked = true;
        void navigator.storage?.persist?.().catch(() => {});
      }
      await store.put(item);
      deps.onChange();
      void kick();
    },
    kick,
    async remove(itemId) {
      const item = await store.get(itemId);
      if (!item) return;
      if (item.accountId !== accountId) throw new Error("The item belongs to another account");
      if (item.state !== "refused") throw new Error("Only a refused item can be removed");
      // Without the start, nothing else would take its round's waiting items off the round.
      await detachRound(item);
      await store.delete(itemId);
      deps.onChange();
    },
  };
}
