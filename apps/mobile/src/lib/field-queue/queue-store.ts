import { openDB } from "idb";
import { FIELD_QUEUE_DB, FIELD_QUEUE_DB_VERSION, type FieldQueueItem } from "./queue-item";

export type FieldQueueStore = {
  put(item: FieldQueueItem): Promise<void>;
  get(id: string): Promise<FieldQueueItem | undefined>;
  /** One account's items, ordered by `id`. */
  list(accountId: string): Promise<FieldQueueItem[]>;
  delete(id: string): Promise<void>;
  /** Reads and writes in one transaction; `null` deletes, a missing item is left alone. */
  update(id: string, change: (item: FieldQueueItem) => FieldQueueItem | null): Promise<void>;
  close(): void;
};

export async function openFieldQueueStore(): Promise<FieldQueueStore> {
  const db = await openDB(FIELD_QUEUE_DB, FIELD_QUEUE_DB_VERSION, {
    upgrade(database) {
      const items = database.createObjectStore("items", { keyPath: "id" });
      items.createIndex("byAccount", ["accountId", "id"]);
    },
  });

  return {
    async put(item) {
      await db.put("items", item);
    },
    get: (id) => db.get("items", id),
    list: (accountId) =>
      db.getAllFromIndex(
        "items",
        "byAccount",
        IDBKeyRange.bound([accountId, ""], [accountId, "\uffff"]),
      ),
    async delete(id) {
      await db.delete("items", id);
    },
    async update(id, change) {
      const tx = db.transaction("items", "readwrite");
      const current = await tx.store.get(id);
      if (current) {
        const next = change(current);
        if (next === null) await tx.store.delete(id);
        else await tx.store.put(next);
      }
      await tx.done;
    },
    close: () => db.close(),
  };
}
