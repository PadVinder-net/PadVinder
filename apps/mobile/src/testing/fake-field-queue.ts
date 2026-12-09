import { useSyncExternalStore } from "react";
import { vi } from "vitest";
import type { FieldQueueValue } from "../lib/field-queue/field-queue-provider";
import type { FieldQueueItem } from "../lib/field-queue/queue-item";

let items: FieldQueueItem[] = [];
let online = true;
let loaded = true;
const listeners = new Set<() => void>();
let snapshot: FieldQueueValue | null = null;

/** The fake's `enqueue`: adds the item, unless a test makes it reject. */
export const fakeEnqueue = vi.fn(async (item: FieldQueueItem) => {
  setFakeQueue({ items: [...items, item] });
});
export const fakeRemove = vi.fn(async () => {});
export const fakeKeep = vi.fn(async () => {});

function value(): FieldQueueValue {
  snapshot ??= {
    items,
    waiting: items.filter((item) => item.state === "waiting"),
    refused: items.filter((item) => item.state === "refused"),
    online,
    loaded,
    enqueue: fakeEnqueue,
    remove: fakeRemove,
    keep: fakeKeep,
    replay: null,
  };
  return snapshot;
}

/** Changes what the fake queue holds, as the store's `onChange` would; screens render again. */
export function setFakeQueue(next: {
  items?: FieldQueueItem[];
  online?: boolean;
  loaded?: boolean;
}) {
  items = next.items ?? items;
  online = next.online ?? online;
  loaded = next.loaded ?? loaded;
  snapshot = null;
  for (const listener of listeners) listener();
}

/** Empty and online, with fresh spies. Call it in `beforeEach`. */
export function resetFakeQueue() {
  fakeEnqueue.mockClear();
  fakeRemove.mockClear();
  fakeEnqueue.mockImplementation(async (item: FieldQueueItem) => {
    setFakeQueue({ items: [...items, item] });
  });
  setFakeQueue({ items: [], online: true, loaded: true });
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/**
 * The module for `vi.mock("…/field-queue-provider", …)`: `useFieldQueue` reads the fake, which a
 * test changes with `setFakeQueue`.
 */
export const fakeFieldQueueModule = {
  useFieldQueue: () => useSyncExternalStore(subscribe, value),
};
