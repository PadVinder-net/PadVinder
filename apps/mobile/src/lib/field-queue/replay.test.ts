import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { deleteDB } from "idb";
import type { PassSafetyTestRequestInput } from "@padvinder/api-client";
import { FIELD_QUEUE_DB, type FieldQueueItem, type SentCopy } from "./queue-item";
import { openFieldQueueStore, type FieldQueueStore } from "./queue-store";
import {
  copiesToReplay,
  createReplay,
  decideReplay,
  REPLAY_WINDOW_MS,
  ReplayRefusedError,
} from "./replay";
import { clearanceCopy } from "./sent-copies";

type Request = FieldQueueItem["request"];
type Answer = { status: number; code: string | null };

const backupTakenAt = "2027-03-01T20:00:00.000Z";
const restore = { id: "restore-2", backupTakenAt };
const minutes = (n: number) => new Date(Date.parse(backupTakenAt) + n * 60_000).toISOString();

function copy(
  id: string,
  kind: SentCopy["kind"],
  answeredAt: string,
  options: { queuedAt?: string; accountId?: string } = {},
): SentCopy {
  return {
    id,
    format: 1,
    accountId: options.accountId ?? "account-1",
    kind,
    request: { method: "POST", path: `/api/${kind}`, body: { id, observedAt: answeredAt } },
    queuedAt: options.queuedAt ?? answeredAt,
    answeredAt,
  };
}

const check = (id: string, answeredAt: string, accountId?: string) =>
  copy(id, "drainCheck.create", answeredAt, { accountId });

let store: FieldQueueStore;
const stores: FieldQueueStore[] = [];

beforeEach(async () => {
  store = await openFieldQueueStore();
  stores.push(store);
});

afterEach(async () => {
  for (const open of stores.splice(0)) open.close();
  await deleteDB(FIELD_QUEUE_DB);
});

async function keepAll(...copies: SentCopy[]) {
  for (const kept of copies) await store.keep(kept);
}

function setup(
  answer: (request: Request, index: number) => Answer | Promise<Answer>,
  options: {
    runningRound?: boolean | (() => boolean);
    locks?: LockManager;
    stopped?: () => boolean;
  } = {},
) {
  const sent: Request[] = [];
  const network: boolean[] = [];
  const reports: Error[] = [];
  const progress: ({ checksLeft: number } | null)[] = [];
  let loggedOut = 0;
  const replay = createReplay({
    store,
    send: async (request) => {
      sent.push(request);
      const answered = await answer(request, sent.length - 1);
      return { ...answered, answeredAt: null };
    },
    locks: options.locks,
    runningRound: async () =>
      typeof options.runningRound === "function"
        ? options.runningRound()
        : (options.runningRound ?? false),
    report: (error) => reports.push(error),
    onProgress: (next) => progress.push(next),
    onLoggedOut: () => {
      loggedOut += 1;
    },
    onNetwork: (online) => network.push(online),
    stopped: options.stopped ?? (() => false),
  });
  return { replay, sent, reports, progress, network, loggedOut: () => loggedOut };
}

const accepted = (): Answer => ({ status: 201, code: null });
const bodyIds = (requests: Request[]) =>
  requests.map((request) => (request.body as { id: string }).id);

describe("decideReplay", () => {
  it("only stores the first marker it sees, also a null one", () => {
    expect(decideReplay(undefined, restore)).toEqual({ kind: "store" });
    expect(decideReplay(undefined, null)).toEqual({ kind: "store" });
  });

  it("does nothing for the same restore", () => {
    expect(decideReplay({ accountId: "a", dataRestoreId: "restore-2" }, restore)).toEqual({
      kind: "none",
    });
    expect(decideReplay({ accountId: "a", dataRestoreId: null }, null)).toEqual({ kind: "none" });
  });

  it("replays from 10 minutes before the backup for a new restore", () => {
    expect(REPLAY_WINDOW_MS).toBe(600_000);
    expect(decideReplay({ accountId: "a", dataRestoreId: "restore-1" }, restore)).toEqual({
      kind: "replay",
      since: new Date(minutes(-10)),
    });
    expect(decideReplay({ accountId: "a", dataRestoreId: null }, restore)).toEqual({
      kind: "replay",
      since: new Date(minutes(-10)),
    });
  });

  it("stores a new null marker without replaying", () => {
    expect(decideReplay({ accountId: "a", dataRestoreId: "restore-1" }, null)).toEqual({
      kind: "store",
    });
  });
});

describe("copiesToReplay", () => {
  it("keeps the copies answered after the moment, by queuedAt and then id", () => {
    const early = check("c-1", minutes(-11));
    const later = copy("c-3", "round.start", minutes(5), { queuedAt: minutes(1) });
    const tie = copy("c-2", "round.stop", minutes(6), { queuedAt: minutes(1) });
    const first = check("c-9", minutes(-1));
    expect(
      copiesToReplay([early, later, tie, first], new Date(minutes(-10))).map((kept) => kept.id),
    ).toEqual(["c-9", "c-2", "c-3"]);
  });
});

describe("createReplay", () => {
  it("replays in order only what was answered after the window", async () => {
    const tooEarly = check("c-1", minutes(-11));
    const start = copy("c-2", "round.start", minutes(-9));
    const late = check("c-3", minutes(60));
    const clearance = clearanceCopy(
      "account-1",
      {
        id: "c-9",
        testVersion: 1,
        passedAt: minutes(-9.5),
        answers: [],
      } satisfies PassSafetyTestRequestInput,
      minutes(-9.5),
      minutes(-9.4),
    );
    await keepAll(tooEarly, start, late, clearance);
    await store.putMarker({ accountId: "account-1", dataRestoreId: "restore-1" });
    const { replay, sent, reports } = setup(accepted);

    expect(await replay.run("account-1", restore)).toBe("done");

    expect(sent).toEqual([clearance.request, start.request, late.request]);
    expect(reports).toEqual([]);
    expect(await store.getMarker("account-1")).toEqual({
      accountId: "account-1",
      dataRestoreId: "restore-2",
    });
  });

  it("stores the first marker it sees and sends nothing", async () => {
    await keepAll(check("c-1", minutes(1)));
    const { replay, sent, progress } = setup(accepted);

    expect(await replay.run("account-1", restore)).toBe("stored");
    expect(await replay.run("account-1", restore)).toBe("nothing");

    expect(sent).toEqual([]);
    expect(progress).toEqual([]);
    expect(await store.getMarker("account-1")).toEqual({
      accountId: "account-1",
      dataRestoreId: "restore-2",
    });
  });

  it("a running round makes it wait", async () => {
    await keepAll(check("c-1", minutes(1)));
    await store.putMarker({ accountId: "account-1", dataRestoreId: "restore-1" });
    const { replay, sent, progress } = setup(accepted, { runningRound: true });

    expect(await replay.run("account-1", restore)).toBe("waiting");

    expect(sent).toEqual([]);
    expect(progress).toEqual([]);
    expect((await store.getMarker("account-1"))?.dataRestoreId).toBe("restore-1");
  });

  it("a cut-short replay runs again", async () => {
    await keepAll(check("c-1", minutes(1)), check("c-2", minutes(2)), check("c-3", minutes(3)));
    await store.putMarker({ accountId: "account-1", dataRestoreId: "restore-1" });
    let failing = true;
    const { replay, sent, progress } = setup((_request, index) => {
      if (failing && index === 1) throw new TypeError("Failed to fetch");
      return accepted();
    });

    expect(await replay.run("account-1", restore)).toBe("interrupted");
    expect((await store.getMarker("account-1"))?.dataRestoreId).toBe("restore-1");
    expect(progress.at(-1)).toBeNull();

    failing = false;
    expect(await replay.run("account-1", restore)).toBe("done");
    expect(bodyIds(sent)).toEqual(["c-1", "c-2", "c-1", "c-2", "c-3"]);
    expect((await store.getMarker("account-1"))?.dataRestoreId).toBe("restore-2");
  });

  it("reports the network as the queue does: down on a failed send, up on any answer", async () => {
    await keepAll(check("c-1", minutes(1)), check("c-2", minutes(2)));
    await store.putMarker({ accountId: "account-1", dataRestoreId: "restore-1" });
    const { replay, network } = setup((_request, index) => {
      if (index === 1) throw new TypeError("Failed to fetch");
      return { status: 409, code: "check_locked" };
    });

    expect(await replay.run("account-1", restore)).toBe("interrupted");

    expect(network).toEqual([true, false]);
  });

  it("sends nothing more once stopped, and keeps the marker", async () => {
    await keepAll(check("c-1", minutes(1)), check("c-2", minutes(2)));
    await store.putMarker({ accountId: "account-1", dataRestoreId: "restore-1" });
    let stopped = false;
    const { replay, sent, progress } = setup(
      () => {
        stopped = true;
        return accepted();
      },
      { stopped: () => stopped },
    );

    expect(await replay.run("account-1", restore)).toBe("interrupted");

    expect(bodyIds(sent)).toEqual(["c-1"]);
    expect(progress.at(-1)).toBeNull();
    expect((await store.getMarker("account-1"))?.dataRestoreId).toBe("restore-1");
  });

  it("does nothing when stopped while it waited for the lock", async () => {
    await keepAll(check("c-1", minutes(1)));
    await store.putMarker({ accountId: "account-1", dataRestoreId: "restore-1" });
    let stopped = false;
    const { replay, sent } = setup(accepted, {
      stopped: () => stopped,
      runningRound: () => {
        stopped = true;
        return false;
      },
      locks: serializingLocks(),
    });

    expect(await replay.run("account-1", restore)).toBe("interrupted");

    expect(sent).toEqual([]);
    expect((await store.getMarker("account-1"))?.dataRestoreId).toBe("restore-1");
  });

  it("ends a run on an answer to retry", async () => {
    await keepAll(check("c-1", minutes(1)), check("c-2", minutes(2)));
    await store.putMarker({ accountId: "account-1", dataRestoreId: "restore-1" });
    const { replay, sent } = setup(() => ({ status: 503, code: null }));

    expect(await replay.run("account-1", restore)).toBe("interrupted");
    expect(bodyIds(sent)).toEqual(["c-1"]);
    expect((await store.getMarker("account-1"))?.dataRestoreId).toBe("restore-1");
  });

  it("refused replays are reported once and never queued", async () => {
    await keepAll(
      check("c-1", minutes(1)),
      check("c-2", minutes(2)),
      check("c-3", minutes(3)),
      check("c-4", minutes(4)),
    );
    await store.putMarker({ accountId: "account-1", dataRestoreId: "restore-1" });
    const queueBefore = await store.list("account-1");
    const answers: Answer[] = [
      { status: 409, code: "check_locked" },
      { status: 403, code: "not_allowed" },
      { status: 201, code: null },
      { status: 409, code: "check_locked" },
    ];
    const { replay, reports } = setup((_request, index) => answers[index]!);

    expect(await replay.run("account-1", restore)).toBe("done");

    expect(reports).toHaveLength(1);
    expect(reports[0]).toBeInstanceOf(ReplayRefusedError);
    expect(reports[0]!.message).toBe(
      "Replay after a restore: 3 refused (check_locked ×2, not_allowed ×1)",
    );
    expect(reports[0]!.message).not.toContain("c-");
    expect(await store.list("account-1")).toEqual(queueBefore);
    expect((await store.getMarker("account-1"))?.dataRestoreId).toBe("restore-2");
  });

  it("names a refusal without a code by its status", async () => {
    await keepAll(check("c-1", minutes(1)));
    await store.putMarker({ accountId: "account-1", dataRestoreId: "restore-1" });
    const { replay, reports } = setup(() => ({ status: 400, code: null }));

    await replay.run("account-1", restore);

    expect(reports.map((error) => error.message)).toEqual([
      "Replay after a restore: 1 refused (status 400 ×1)",
    ]);
  });

  it("only the account's copies", async () => {
    await keepAll(check("c-1", minutes(1)), check("c-2", minutes(2), "account-2"));
    await store.putMarker({ accountId: "account-1", dataRestoreId: "restore-1" });
    await store.putMarker({ accountId: "account-2", dataRestoreId: "restore-1" });
    const { replay, sent, progress } = setup(accepted);

    expect(await replay.run("account-1", restore)).toBe("done");

    expect(bodyIds(sent)).toEqual(["c-1"]);
    expect(progress).toEqual([{ checksLeft: 1 }, { checksLeft: 0 }, null]);
    expect((await store.getMarker("account-2"))?.dataRestoreId).toBe("restore-1");
  });

  it("a 401 stops and asks for the login", async () => {
    await keepAll(check("c-1", minutes(1)), check("c-2", minutes(2)));
    await store.putMarker({ accountId: "account-1", dataRestoreId: "restore-1" });
    const { replay, sent, progress, loggedOut } = setup(() => ({
      status: 401,
      code: "not_logged_in",
    }));

    expect(await replay.run("account-1", restore)).toBe("interrupted");

    expect(loggedOut()).toBe(1);
    expect(bodyIds(sent)).toEqual(["c-1"]);
    expect(progress.at(-1)).toBeNull();
    expect((await store.getMarker("account-1"))?.dataRestoreId).toBe("restore-1");
  });

  it("progress counts checks only", async () => {
    await keepAll(
      copy("c-1", "round.start", minutes(1)),
      check("c-2", minutes(2)),
      copy("c-3", "drainCheck.change", minutes(3)),
      copy("c-4", "round.stop", minutes(4)),
    );
    await store.putMarker({ accountId: "account-1", dataRestoreId: "restore-1" });
    const { replay, progress } = setup(accepted);

    await replay.run("account-1", restore);

    expect(progress).toEqual([
      { checksLeft: 2 },
      { checksLeft: 2 },
      { checksLeft: 1 },
      { checksLeft: 0 },
      { checksLeft: 0 },
      null,
    ]);
  });

  it("holds the queue's lock", async () => {
    await keepAll(check("c-1", minutes(1)));
    await store.putMarker({ accountId: "account-1", dataRestoreId: "restore-1" });
    const requests: { name: string; options: LockOptions | undefined }[] = [];
    let held = false;
    const sentWhileHeld: boolean[] = [];
    const locks = {
      request: async (
        name: string,
        optionsOrCallback: LockOptions | ((lock: Lock | null) => Promise<unknown>),
        maybeCallback?: (lock: Lock | null) => Promise<unknown>,
      ) => {
        const callback =
          typeof optionsOrCallback === "function" ? optionsOrCallback : maybeCallback!;
        requests.push({
          name,
          options: typeof optionsOrCallback === "function" ? undefined : optionsOrCallback,
        });
        held = true;
        try {
          return await callback({ name, mode: "exclusive" });
        } finally {
          held = false;
        }
      },
    } as unknown as LockManager;
    const { replay } = setup(
      () => {
        sentWhileHeld.push(held);
        return accepted();
      },
      { locks },
    );

    expect(await replay.run("account-1", restore)).toBe("done");

    expect(requests).toHaveLength(1);
    expect(requests[0]!.name).toBe("padvinder-field-queue");
    expect(requests[0]!.options?.ifAvailable).toBeUndefined();
    expect(sentWhileHeld).toEqual([true]);
  });

  it("decides again inside the lock, so two runs replay once", async () => {
    await keepAll(check("c-1", minutes(1)), check("c-2", minutes(2)));
    await store.putMarker({ accountId: "account-1", dataRestoreId: "restore-1" });
    const { replay, sent, reports } = setup(
      (_request, index) => (index === 0 ? { status: 409, code: "check_locked" } : accepted()),
      { locks: serializingLocks() },
    );

    const results = await Promise.all([
      replay.run("account-1", restore),
      replay.run("account-1", restore),
    ]);

    expect(results).toEqual(["done", "nothing"]);
    expect(bodyIds(sent)).toEqual(["c-1", "c-2"]);
    expect(reports).toHaveLength(1);
    expect((await store.getMarker("account-1"))?.dataRestoreId).toBe("restore-2");
  });

  it("waits when a round started while it waited for the lock", async () => {
    await keepAll(check("c-1", minutes(1)));
    await store.putMarker({ accountId: "account-1", dataRestoreId: "restore-1" });
    let asked = 0;
    const { replay, sent, progress } = setup(accepted, {
      locks: serializingLocks(),
      runningRound: () => (asked += 1) > 1,
    });

    expect(await replay.run("account-1", restore)).toBe("waiting");

    expect(asked).toBe(2);
    expect(sent).toEqual([]);
    expect(progress).toEqual([]);
    expect((await store.getMarker("account-1"))?.dataRestoreId).toBe("restore-1");
  });
});

/** Grants the lock to one callback at a time, in the order asked, as `navigator.locks` does. */
function serializingLocks(): LockManager {
  let tail: Promise<unknown> = Promise.resolve();
  return {
    request: (name: string, callback: (lock: Lock | null) => Promise<unknown>) => {
      const result = tail.then(() => callback({ name, mode: "exclusive" }));
      tail = result.catch(() => {});
      return result;
    },
  } as unknown as LockManager;
}
