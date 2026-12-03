import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { deleteDB } from "idb";
import { createFieldQueue, nextDelayMs, type FieldQueue } from "./field-queue";
import { FIELD_QUEUE_DB, type FieldQueueItem } from "./queue-item";
import { openFieldQueueStore, type FieldQueueStore } from "./queue-store";

type Request = FieldQueueItem["request"];
type Answer = { status: number; code: string | null };

let sequence = 0;

function item(kind: FieldQueueItem["kind"], request: Request, accountId = "account-1") {
  sequence += 1;
  return {
    id: `item-${String(sequence).padStart(3, "0")}`,
    format: 1,
    accountId,
    kind,
    request,
    subject: {},
    queuedAt: "2027-03-01T20:00:00.000Z",
    state: "waiting",
    attempts: 0,
    refusal: null,
  } satisfies FieldQueueItem;
}

function check(roundId: string | null = null, accountId = "account-1") {
  return item(
    "drainCheck.create",
    { method: "POST", path: "/api/drain-checks", body: { id: `check-${sequence}`, roundId } },
    accountId,
  );
}

const startRound = (roundId: string) =>
  item("round.start", { method: "POST", path: "/api/rounds", body: { id: roundId } });
const stopRound = (roundId: string) =>
  item("round.stop", { method: "POST", path: `/api/rounds/${roundId}/stop`, body: {} });

function fakeTimers() {
  const pending: { ms: number; run: () => void }[] = [];
  const setTimer = ((run: () => void, ms: number) => {
    pending.push({ ms, run });
    return pending.length as unknown as ReturnType<typeof setTimeout>;
  }) as typeof setTimeout;
  return {
    setTimer,
    pending,
    fire() {
      const next = pending.shift();
      if (!next) throw new Error("No timer pending");
      next.run();
      return next.ms;
    },
  };
}

function fakeLocks() {
  let held = false;
  return {
    request: async (
      _name: string,
      _options: LockOptions,
      callback: (lock: Lock | null) => Promise<unknown>,
    ) => {
      if (held) return callback(null);
      held = true;
      try {
        return await callback({ name: "padvinder-field-queue", mode: "exclusive" });
      } finally {
        held = false;
      }
    },
  } as unknown as LockManager;
}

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

function setup(
  answer: (request: Request) => Answer | Promise<Answer>,
  options: { locks?: LockManager } = {},
) {
  const sent: Request[] = [];
  const done: string[] = [];
  const network: boolean[] = [];
  const timers = fakeTimers();
  const queue: FieldQueue = createFieldQueue({
    store,
    send: async (request) => {
      sent.push(request);
      return answer(request);
    },
    locks: options.locks,
    onChange: () => {},
    onDone: (done_) => done.push(done_.id),
    onNetwork: (ok) => network.push(ok),
    setTimer: timers.setTimer,
  });
  return { queue, sent, done, network, timers };
}

// The store hands back copies, so a request is recognized by its contents.
function same(request: Request, queued: FieldQueueItem) {
  return JSON.stringify(request) === JSON.stringify(queued.request);
}

async function putAll(...items: FieldQueueItem[]) {
  for (const queued of items) await store.put(queued);
}

describe("nextDelayMs", () => {
  it("doubles from 2 seconds up to 30 seconds", () => {
    expect([1, 2, 3, 4, 5, 6, 20].map(nextDelayMs)).toEqual([
      2_000, 4_000, 8_000, 16_000, 30_000, 30_000, 30_000,
    ]);
  });
});

describe("field queue", () => {
  it("sends one at a time, oldest first", async () => {
    let inFlight = 0;
    let most = 0;
    const { queue, sent, done } = setup(async () => {
      inFlight += 1;
      most = Math.max(most, inFlight);
      await new Promise((resolve) => setTimeout(resolve, 1));
      inFlight -= 1;
      return { status: 201, code: null };
    });
    const [a, b, c] = [check(), check(), check()];
    await putAll(c, a, b);

    queue.start("account-1");
    void queue.kick();
    await queue.kick();

    expect(sent).toEqual([a.request, b.request, c.request]);
    expect(done).toEqual([a.id, b.id, c.id]);
    expect(most).toBe(1);
    expect(await store.list("account-1")).toEqual([]);
  });

  it("a network error or a 503 keeps the item and tries again after 2, 4, 8, 16, then 30 seconds", async () => {
    let calls = 0;
    const { queue, sent, network, timers } = setup(async () => {
      calls += 1;
      if (calls === 6) return { status: 201, code: null };
      if (calls % 2 === 1) throw new TypeError("Failed to fetch");
      return { status: 503, code: null };
    });
    const queued = check();
    await putAll(queued);

    queue.start("account-1");
    await queue.kick();
    const delays: number[] = [];
    for (let attempt = 1; attempt <= 5; attempt += 1) {
      expect((await store.get(queued.id))?.attempts).toBe(attempt);
      delays.push(timers.fire());
      await queue.kick();
    }

    expect(delays).toEqual([2_000, 4_000, 8_000, 16_000, 30_000]);
    expect(sent).toHaveLength(6);
    expect(network).toEqual([false, true, false, true, false, true]);
    expect(await store.get(queued.id)).toBeUndefined();
    expect(timers.pending).toEqual([]);
  });

  it("409 round_unknown waits like a network error", async () => {
    const { queue, sent, timers } = setup(() => ({ status: 409, code: "round_unknown" }));
    const [first, second] = [check("round-1"), check()];
    await putAll(first, second);

    queue.start("account-1");
    await queue.kick();

    expect(sent).toEqual([first.request]);
    expect(await store.get(first.id)).toMatchObject({ state: "waiting", attempts: 1 });
    expect(timers.pending.map((timer) => timer.ms)).toEqual([2_000]);
  });

  it("a 403 safety_test_required is kept as refused with its code, and the next item is sent", async () => {
    const { queue, sent, done } = setup((request) =>
      same(request, first)
        ? { status: 403, code: "safety_test_required" }
        : { status: 201, code: null },
    );
    const [first, second] = [check(), check()];
    await putAll(first, second);

    queue.start("account-1");
    await queue.kick();

    expect(sent).toEqual([first.request, second.request]);
    expect(done).toEqual([second.id]);
    expect(await store.list("account-1")).toEqual([
      { ...first, state: "refused", refusal: { status: 403, code: "safety_test_required" } },
    ]);
  });

  it("a 401 keeps every item, marks none refused, and sending resumes after start(sameAccount)", async () => {
    let loggedIn = false;
    const { queue, sent, timers } = setup(() =>
      loggedIn ? { status: 201, code: null } : { status: 401, code: "not_logged_in" },
    );
    const [first, second] = [check(), check()];
    await putAll(first, second);

    queue.start("account-1");
    await queue.kick();

    expect(sent).toEqual([first.request]);
    expect(await store.list("account-1")).toEqual([first, second]);
    expect(timers.pending).toEqual([]);

    queue.stop();
    loggedIn = true;
    queue.start("account-1");
    await queue.kick();

    expect(sent).toEqual([first.request, first.request, second.request]);
    expect(await store.list("account-1")).toEqual([]);
  });

  it("another account's items are neither sent nor listed", async () => {
    const { queue, sent } = setup(() => ({ status: 201, code: null }));
    const mine = check(null, "account-1");
    const theirs = check(null, "account-2");
    await putAll(mine, theirs);

    queue.start("account-1");
    await queue.kick();

    expect(sent).toEqual([mine.request]);
    expect(await store.list("account-1")).toEqual([]);
    expect(await store.list("account-2")).toEqual([theirs]);
  });

  it("sends nothing before start and after stop", async () => {
    const { queue, sent } = setup(() => ({ status: 201, code: null }));
    await queue.enqueue(check());
    await queue.kick();
    expect(sent).toEqual([]);

    queue.start("account-1");
    await queue.kick();
    queue.stop();
    await queue.enqueue(check());
    await queue.kick();

    expect(sent).toHaveLength(1);
  });

  it("stop clears a scheduled retry and does not go on to the next item", async () => {
    let release: (answer: Answer) => void = () => {};
    const { queue, sent, timers } = setup((request) =>
      same(request, first)
        ? new Promise<Answer>((resolve) => (release = resolve))
        : { status: 201, code: null },
    );
    const [first, second] = [check(), check()];
    await putAll(first, second);

    queue.start("account-1");
    const run = queue.kick();
    await expect.poll(() => sent.length).toBe(1);
    queue.stop();
    release({ status: 503, code: null });
    await run;

    expect(sent).toEqual([first.request]);
    expect(timers.pending).toEqual([]);
    expect((await store.get(first.id))?.attempts).toBe(1);
  });

  it("sends an item enqueued during a run in the same run", async () => {
    let release: (answer: Answer) => void = () => {};
    const { queue, sent } = setup((request) =>
      same(request, first)
        ? new Promise<Answer>((resolve) => (release = resolve))
        : { status: 201, code: null },
    );
    const first = check();
    const later = check();
    await putAll(first);

    queue.start("account-1");
    const run = queue.kick();
    await expect.poll(() => sent.length).toBe(1);
    await queue.enqueue(later);
    release({ status: 201, code: null });
    await run;
    await queue.kick();

    expect(sent).toEqual([first.request, later.request]);
    expect(await store.list("account-1")).toEqual([]);
  });

  it("a refused start sends its checks on their own and drops its stop", async () => {
    const { queue, sent } = setup((request) =>
      request.path === "/api/rounds"
        ? { status: 403, code: "safety_test_required" }
        : { status: 201, code: null },
    );
    const start = startRound("round-1");
    const inRound = check("round-1");
    const stop = stopRound("round-1");
    const otherRound = check("round-2");
    await putAll(start, inRound, stop, otherRound);

    queue.start("account-1");
    await queue.kick();

    expect(sent).toEqual([
      start.request,
      { ...inRound.request, body: { ...(inRound.request.body as object), roundId: null } },
      otherRound.request,
    ]);
    expect(await store.list("account-1")).toEqual([
      { ...start, state: "refused", refusal: { status: 403, code: "safety_test_required" } },
    ]);
  });

  it("keeps a change of a check behind the create of that check", async () => {
    const { queue, sent } = setup(() => ({ status: 201, code: null }));
    const create = check();
    const change = item("drainCheck.change", {
      method: "PATCH",
      path: "/api/drain-checks/check-1",
      body: { note: "Deksel zat vast" },
    });
    const remove = item("drainCheck.remove", {
      method: "DELETE",
      path: "/api/drain-checks/check-1",
      body: null,
    });
    await putAll(remove, change, create);

    queue.start("account-1");
    await queue.kick();

    expect(sent).toEqual([create.request, change.request, remove.request]);
  });

  it("a reload in the middle sends the rest once", async () => {
    const [first, second, third] = [check(), check(), check()];
    await putAll(first, second, third);
    const before = setup((request) =>
      same(request, first) ? { status: 201, code: null } : new Promise<Answer>(() => {}),
    );
    before.queue.start("account-1");
    void before.queue.kick();
    await expect.poll(() => before.sent.length).toBe(2);

    const after = setup(() => ({ status: 201, code: null }));
    after.queue.start("account-1");
    await after.queue.kick();

    expect(after.sent).toEqual([second.request, third.request]);
    expect(await store.list("account-1")).toEqual([]);
  });

  it("the lock keeps a second sender out", async () => {
    const locks = fakeLocks();
    let release: (answer: Answer) => void = () => {};
    const one = setup(
      (request) =>
        same(request, first)
          ? new Promise<Answer>((resolve) => (release = resolve))
          : { status: 201, code: null },
      { locks },
    );
    const two = setup(() => ({ status: 201, code: null }), { locks });
    const [first, second] = [check(), check()];
    await putAll(first, second);

    one.queue.start("account-1");
    const run = one.queue.kick();
    await expect.poll(() => one.sent.length).toBe(1);
    two.queue.start("account-1");
    await two.queue.kick();
    release({ status: 201, code: null });
    await run;

    expect(two.sent).toEqual([]);
    expect(one.sent).toEqual([first.request, second.request]);
    expect(await store.list("account-1")).toEqual([]);
  });

  it("remove deletes a refused item and refuses to delete a waiting one", async () => {
    const { queue } = setup(() => ({ status: 201, code: null }));
    const refused: FieldQueueItem = {
      ...check(),
      state: "refused",
      refusal: { status: 404, code: "not_found" },
    };
    const waiting = check();
    await putAll(refused, waiting);

    await queue.remove(refused.id);
    await expect(queue.remove(waiting.id)).rejects.toThrow();

    expect(await store.list("account-1")).toEqual([waiting]);
  });
});
