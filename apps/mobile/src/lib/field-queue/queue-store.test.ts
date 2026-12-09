import { afterEach, describe, expect, it, vi } from "vitest";
import { forceCloseDatabase } from "fake-indexeddb";
import { deleteDB, openDB } from "idb";
import {
  FIELD_QUEUE_DB,
  FIELD_QUEUE_DB_VERSION,
  type FieldQueueItem,
  type SentCopy,
} from "./queue-item";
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

function copy(id: string, answeredAt: string, accountId = "account-1"): SentCopy {
  return {
    id,
    format: 1,
    accountId,
    kind: "drainCheck.create",
    request: { method: "POST", path: "/api/drain-checks", body: { id } },
    queuedAt: "2027-03-01T20:00:00.000Z",
    answeredAt,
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

  it("upgrading from version 1 keeps the items", async () => {
    const old = await openDB(FIELD_QUEUE_DB, 1, {
      upgrade(db) {
        const items = db.createObjectStore("items", { keyPath: "id" });
        items.createIndex("byAccount", ["accountId", "id"]);
      },
    });
    await old.put("items", item("a"));
    await old.put("items", item("b"));
    old.close();

    const store = await open();
    expect((await store.list("account-1")).map((i) => i.id)).toEqual(["a", "b"]);
    expect(await store.listSent("account-1")).toEqual([]);
  });

  it("complete moves an item in one transaction", async () => {
    const store = await open();
    const queued = item("a");
    await store.put(queued);

    await store.complete("a", "2027-03-12T20:15:00.000Z");

    expect(await store.get("a")).toBeUndefined();
    expect(await store.listSent("account-1")).toEqual([
      {
        id: "a",
        format: 1,
        accountId: "account-1",
        kind: queued.kind,
        request: queued.request,
        queuedAt: queued.queuedAt,
        answeredAt: "2027-03-12T20:15:00.000Z",
      },
    ]);
  });

  it("complete does nothing for a missing item", async () => {
    const store = await open();
    await store.complete("missing", "2027-03-12T20:15:00.000Z");
    expect(await store.listSent("account-1")).toEqual([]);
  });

  it("copies are per account", async () => {
    const store = await open();
    await store.keep(copy("a", "2027-03-12T20:00:00.000Z"));
    await store.keep(copy("b", "2027-03-12T20:00:00.000Z", "account-2"));

    expect((await store.listSent("account-1")).map((c) => c.id)).toEqual(["a"]);
    expect((await store.listSent("account-2")).map((c) => c.id)).toEqual(["b"]);
  });

  it("pruneSent removes copies answered before the time", async () => {
    const store = await open();
    await store.keep(copy("a", "2027-03-01T00:00:00.000Z"));
    await store.keep(copy("b", "2027-03-10T00:00:00.000Z"));
    await store.keep(copy("c", "2027-03-01T00:00:00.000Z", "account-2"));

    const removed = await store.pruneSent("account-1", new Date("2027-03-05T00:00:00.000Z"));

    expect(removed).toBe(1);
    expect((await store.listSent("account-1")).map((c) => c.id)).toEqual(["b"]);
    expect((await store.listSent("account-2")).map((c) => c.id)).toEqual(["c"]);
  });

  it("markers round-trip per account", async () => {
    const store = await open();
    expect(await store.getMarker("account-1")).toBeUndefined();
    await store.putMarker({ accountId: "account-1", dataRestoreId: "restore-1" });
    await store.putMarker({ accountId: "account-2", dataRestoreId: null });

    expect(await store.getMarker("account-1")).toEqual({
      accountId: "account-1",
      dataRestoreId: "restore-1",
    });
    expect(await store.getMarker("account-2")).toEqual({
      accountId: "account-2",
      dataRestoreId: null,
    });
  });
});
