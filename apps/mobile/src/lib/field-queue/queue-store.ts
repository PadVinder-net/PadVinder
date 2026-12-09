import { openDB, type IDBPDatabase } from "idb";
import {
  FIELD_QUEUE_DB,
  FIELD_QUEUE_DB_VERSION,
  type FieldQueueItem,
  type RestoreMarker,
  type SentCopy,
} from "./queue-item";

export type FieldQueueStore = {
  put(item: FieldQueueItem): Promise<void>;
  get(id: string): Promise<FieldQueueItem | undefined>;
  /** One account's items, ordered by `id`. */
  list(accountId: string): Promise<FieldQueueItem[]>;
  delete(id: string): Promise<void>;
  /** Reads and writes in one transaction; `null` deletes, a missing item is left alone. */
  update(id: string, change: (item: FieldQueueItem) => FieldQueueItem | null): Promise<void>;
  /** Moves an item to the kept log in one transaction; a missing item is left alone. */
  complete(itemId: string, answeredAt: string): Promise<void>;
  keep(copy: SentCopy): Promise<void>;
  /** One account's copies, ordered by `id`. */
  listSent(accountId: string): Promise<SentCopy[]>;
  /** Removes the account's copies answered before `before`; resolves with how many. */
  pruneSent(accountId: string, before: Date): Promise<number>;
  getMarker(accountId: string): Promise<RestoreMarker | undefined>;
  putMarker(marker: RestoreMarker): Promise<void>;
  close(): void;
};

function isClosedConnection(error: unknown): boolean {
  return (error as { name?: unknown } | null)?.name === "InvalidStateError";
}

/**
 * Opens the store; rejects when the database cannot be opened. The connection lasts the session,
 * so the store opens a new one when the browser drops it (`terminated`, or an operation failing
 * with an `InvalidStateError`), and closes it when a later version of the database waits for it.
 */
export async function openFieldQueueStore(): Promise<FieldQueueStore> {
  let connection: Promise<IDBPDatabase> | null = null;
  let closed = false;

  function forget(opening: Promise<IDBPDatabase>) {
    if (connection === opening) connection = null;
  }

  function database(): Promise<IDBPDatabase> {
    if (closed) return Promise.reject(new Error("The field queue store is closed"));
    if (connection) return connection;
    const opening: Promise<IDBPDatabase> = openDB(FIELD_QUEUE_DB, FIELD_QUEUE_DB_VERSION, {
      upgrade(db, oldVersion) {
        if (oldVersion < 1) {
          const items = db.createObjectStore("items", { keyPath: "id" });
          items.createIndex("byAccount", ["accountId", "id"]);
        }
        if (oldVersion < 2) {
          const sent = db.createObjectStore("sent", { keyPath: "id" });
          sent.createIndex("byAccount", ["accountId", "id"]);
          db.createObjectStore("restore-markers", { keyPath: "accountId" });
        }
      },
      blocking() {
        forget(opening);
        void opening.then((db) => db.close());
      },
      terminated: () => forget(opening),
    });
    connection = opening;
    opening.catch(() => forget(opening));
    return opening;
  }

  async function withDatabase<T>(operation: (db: IDBPDatabase) => Promise<T>): Promise<T> {
    const current = database();
    try {
      return await operation(await current);
    } catch (error) {
      if (!isClosedConnection(error)) throw error;
      forget(current);
      return operation(await database());
    }
  }

  await database();

  return {
    put: (item) => withDatabase(async (db) => void (await db.put("items", item))),
    get: (id) => withDatabase((db) => db.get("items", id)),
    list: (accountId) =>
      withDatabase((db) =>
        db.getAllFromIndex(
          "items",
          "byAccount",
          IDBKeyRange.bound([accountId, ""], [accountId, "\uffff"]),
        ),
      ),
    delete: (id) => withDatabase((db) => db.delete("items", id)),
    update: (id, change) =>
      withDatabase(async (db) => {
        const tx = db.transaction("items", "readwrite");
        const current = await tx.store.get(id);
        if (current) {
          const next = change(current);
          if (next === null) await tx.store.delete(id);
          else await tx.store.put(next);
        }
        await tx.done;
      }),
    complete: (itemId, answeredAt) =>
      withDatabase(async (db) => {
        const tx = db.transaction(["items", "sent"], "readwrite");
        const queued = await tx.objectStore("items").get(itemId);
        if (queued) {
          await tx.objectStore("items").delete(itemId);
          const copy: SentCopy = {
            id: queued.id,
            format: 1,
            accountId: queued.accountId,
            kind: queued.kind,
            request: queued.request,
            queuedAt: queued.queuedAt,
            answeredAt,
          };
          await tx.objectStore("sent").put(copy);
        }
        await tx.done;
      }),
    keep: (copy) => withDatabase(async (db) => void (await db.put("sent", copy))),
    listSent: (accountId) =>
      withDatabase((db) =>
        db.getAllFromIndex(
          "sent",
          "byAccount",
          IDBKeyRange.bound([accountId, ""], [accountId, "\uffff"]),
        ),
      ),
    pruneSent: (accountId, before) =>
      withDatabase(async (db) => {
        const tx = db.transaction("sent", "readwrite");
        const cutoff = before.getTime();
        let removed = 0;
        const range = IDBKeyRange.bound([accountId, ""], [accountId, "\uffff"]);
        for (
          let cursor = await tx.store.index("byAccount").openCursor(range);
          cursor;
          cursor = await cursor.continue()
        ) {
          if (Date.parse((cursor.value as SentCopy).answeredAt) < cutoff) {
            await cursor.delete();
            removed += 1;
          }
        }
        await tx.done;
        return removed;
      }),
    getMarker: (accountId) => withDatabase((db) => db.get("restore-markers", accountId)),
    putMarker: (marker) =>
      withDatabase(async (db) => void (await db.put("restore-markers", marker))),
    close() {
      closed = true;
      void connection?.then(
        (db) => db.close(),
        () => {},
      );
      connection = null;
    },
  };
}
