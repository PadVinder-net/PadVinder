import type { CreateDrainCheckRequest, StartRoundRequest } from "@padvinder/contracts";
import { stopRoundPath } from "./field-writes";
import type { FieldQueueItem } from "./queue-item";
import { classifyAnswer } from "./queue-outcome";
import type { FieldQueueStore } from "./queue-store";

const LOCK_NAME = "padvinder-field-queue";

type Answer = { status: number; code: string | null };

export type FieldQueueDeps = {
  store: FieldQueueStore;
  send(request: FieldQueueItem["request"]): Promise<Answer>;
  locks?: LockManager;
  onChange(): void;
  onDone(item: FieldQueueItem): void;
  onNetwork(ok: boolean): void;
  setTimer?: typeof setTimeout;
};

export type FieldQueue = {
  /** Sends the account's items from now until `stop`. */
  start(accountId: string): void;
  stop(): void;
  enqueue(item: FieldQueueItem): Promise<void>;
  /** Resolves when the run it started or joined has ended. */
  kick(): Promise<void>;
  /** Deletes a refused item; rejects for a waiting one. */
  remove(itemId: string): Promise<void>;
};

/** `attempts` counts the failed tries so far, so the first retry waits 2 seconds. */
export function nextDelayMs(attempts: number): number {
  return Math.min(30_000, 2_000 * 2 ** Math.max(0, attempts - 1));
}

let persistAsked = false;

/** `waiting`: a timer or the next `start` goes on; `stopped`: `stop` or `start` came during the run. */
type RunEnd = "idle" | "waiting" | "stopped";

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

  function kick(): Promise<void> {
    if (running) {
      again = true;
      return running;
    }
    running = (async () => {
      try {
        let end: RunEnd;
        do {
          again = false;
          scheduled = null;
          end = await runLocked();
        } while (again && end !== "waiting");
      } finally {
        running = null;
      }
    })();
    return running;
  }

  async function runLocked(): Promise<RunEnd> {
    if (accountId === null) return "idle";
    if (!deps.locks) return run();
    const end = await deps.locks.request(LOCK_NAME, { ifAvailable: true }, (lock) =>
      lock ? run() : null,
    );
    if (end !== null) return end;
    // Another tab is sending, maybe for another account: look again later.
    schedule(nextDelayMs(1));
    return "waiting";
  }

  async function run(): Promise<RunEnd> {
    const mine = session;
    const account = accountId;
    if (account === null) return "idle";
    // The list is read again for every item, so an item enqueued during the run is sent in it.
    for (;;) {
      const next = (await store.list(account)).find((item) => item.state === "waiting");
      if (session !== mine) return "stopped";
      if (!next) return "idle";

      let answer: Answer | null = null;
      try {
        answer = await deps.send(next.request);
        deps.onNetwork(true);
      } catch {
        deps.onNetwork(false);
      }
      const result = answer ? classifyAnswer(answer.status, answer.code) : "retry";

      if (result === "done") {
        await store.delete(next.id);
        deps.onChange();
        deps.onDone(next);
      } else if (result === "refused" && answer) {
        await refuse(next, answer);
      } else if (result === "retry") {
        await store.update(next.id, (item) => ({ ...item, attempts: item.attempts + 1 }));
        deps.onChange();
        if (session !== mine) return "stopped";
        schedule(nextDelayMs(next.attempts + 1));
        return "waiting";
      } else {
        return session === mine ? "waiting" : "stopped";
      }
      if (session !== mine) return "stopped";
    }
  }

  // The start is marked refused last: after a reload in between, it is sent again and this repeats.
  async function refuse(refused: FieldQueueItem, answer: Answer) {
    if (refused.kind === "round.start") {
      const roundId = (refused.request.body as StartRoundRequest).id;
      for (const item of await store.list(refused.accountId)) {
        if (item.state !== "waiting") continue;
        if (
          item.kind === "drainCheck.create" &&
          (item.request.body as CreateDrainCheckRequest).roundId === roundId
        ) {
          await store.update(item.id, (current) => ({
            ...current,
            request: {
              ...current.request,
              body: { ...(current.request.body as CreateDrainCheckRequest), roundId: null },
            },
          }));
        } else if (item.kind === "round.stop" && item.request.path === stopRoundPath(roundId)) {
          // The round does not exist on the server, so its stop could only be refused.
          await store.delete(item.id);
        }
      }
    }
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
      void kick();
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
      if (item.state !== "refused") throw new Error("Only a refused item can be removed");
      await store.delete(itemId);
      deps.onChange();
    },
  };
}
