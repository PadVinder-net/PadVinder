import { afterEach, describe, expect, it, vi } from "vitest";
import { forceCloseDatabase } from "fake-indexeddb";
import { deleteDB, openDB } from "idb";
import { FIELD_QUEUE_DB, FIELD_QUEUE_DB_VERSION, type FieldQueueItem } from "./queue-item";
import { openFieldQueueStore, type FieldQueueStore } from "./queue-store";

function item(id: string, accountId = "account-1"): FieldQueueItem {
  return {
    id,
    format: 1,
    accountId,
    kind: "drainCheck.create",
    request: { method: "POST", path: "/api/drain-checks", body: { id } },
    subject: { drainId: "drain-1" },
    queuedAt: "2027-03-01T20:00:00.000Z",
    state: "waiting",
    attempts: 0,
    refusal: null,
  };
}

const opened: FieldQueueStore[] = [];

async function open() {
  const store = await openFieldQueueStore();
  opened.push(store);
  return store;
}

afterEach(async () => {
  vi.restoreAllMocks();
  for (const store of opened.splice(0)) store.close();
  await deleteDB(FIELD_QUEUE_DB);
});

describe("field queue store", () => {
  it("lists one account's items in id order and never another's", async () => {
    const store = await open();
    await store.put(item("c"));
    await store.put(item("a"));
    await store.put(item("b", "account-2"));
    await store.put(item("d"));

    expect((await store.list("account-1")).map((i) => i.id)).toEqual(["a", "c", "d"]);
    expect((await store.list("account-2")).map((i) => i.id)).toEqual(["b"]);
  });

  it("gets and deletes an item", async () => {
    const store = await open();
    await store.put(item("a"));
    expect((await store.get("a"))?.id).toBe("a");
    await store.delete("a");
    expect(await store.get("a")).toBeUndefined();
  });

  it("changes an item with update and deletes it when the change gives null", async () => {
    const store = await open();
    await store.put(item("a"));
    await store.update("a", (current) => ({ ...current, attempts: current.attempts + 1 }));
    expect((await store.get("a"))?.attempts).toBe(1);

    await store.update("a", () => null);
    expect(await store.get("a")).toBeUndefined();
  });

  it("does nothing when update names a missing item", async () => {
    const store = await open();
    await store.update("missing", () => item("missing"));
    expect(await store.get("missing")).toBeUndefined();
  });

  it("keeps items after closing and reopening the database", async () => {
    const first = await open();
    await first.put(item("a"));
    first.close();

    const second = await open();
    expect((await second.list("account-1")).map((i) => i.id)).toEqual(["a"]);
  });

  it("reopens its connection after the browser closed it", async () => {
    const transaction = vi.spyOn(IDBDatabase.prototype, "transaction");
    const store = await open();
    await store.put(item("a"));
    const first = transaction.mock.contexts[0] as IDBDatabase;

    forceCloseDatabase(first as never);
    await store.put(item("b"));

    expect((await store.list("account-1")).map((i) => i.id)).toEqual(["a", "b"]);
    expect(transaction.mock.contexts.at(-1)).not.toBe(first);
  });

  it("retries an operation once on a new connection when the old one was closed", async () => {
    const transaction = vi.spyOn(IDBDatabase.prototype, "transaction");
    const store = await open();
    await store.put(item("a"));
    // Closed without a close event: the next transaction fails with an InvalidStateError.
    (transaction.mock.contexts[0] as IDBDatabase).close();

    await store.update("a", (current) => ({ ...current, attempts: 1 }));

    expect((await store.get("a"))?.attempts).toBe(1);
  });

  it("does not block a later version of the database", async () => {
    const store = await open();
    await store.put(item("a"));

    const later = await openDB(FIELD_QUEUE_DB, FIELD_QUEUE_DB_VERSION + 1);
    later.close();
  });
});
