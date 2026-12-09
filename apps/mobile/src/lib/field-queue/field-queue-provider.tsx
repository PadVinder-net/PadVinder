import {
  apiErrorCode,
  refetchAppMap,
  refetchDrainCheck,
  refetchMe,
  refetchRounds,
  requestApi,
} from "@padvinder/api-client";
import { captureHandledError } from "@padvinder/ui";
import { useQueryClient } from "@tanstack/react-query";
import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { useConnection } from "../../hooks/use-connection";
import { createFieldQueue, type FieldQueue } from "./field-queue";
import type { FieldQueueItem, SentCopy } from "./queue-item";
import { openFieldQueueStore, type FieldQueueStore } from "./queue-store";
import { answeredAtOf } from "./sent-copies";

/** A request that hangs would hold the queue, and the lock of every other tab, until it ends. */
const SEND_TIMEOUT_MS = 20_000;

async function send(request: FieldQueueItem["request"]) {
  const response = await requestApi(request.path, {
    method: request.method,
    ...(request.body === null
      ? {}
      : { headers: { "content-type": "application/json" }, body: JSON.stringify(request.body) }),
    signal: AbortSignal.timeout(SEND_TIMEOUT_MS),
  });
  const code = response.ok
    ? null
    : await response.json().then(
        (body: unknown) => apiErrorCode(body),
        () => null,
      );
  return { status: response.status, code, answeredAt: answeredAtOf(response) };
}

export type FieldQueueValue = {
  items: FieldQueueItem[];
  waiting: FieldQueueItem[];
  refused: FieldQueueItem[];
  online: boolean;
  /** True once the store's items were read the first time (or the store failed): before that,
   *  `items` is empty without meaning that nothing waits. */
  loaded: boolean;
  enqueue(item: FieldQueueItem): Promise<void>;
  remove(itemId: string): Promise<void>;
  /** Writes a copy to the kept log; one copy per `id`, so a resend writes it again in place. */
  keep(copy: SentCopy): Promise<void>;
};

const missingProvider = () => Promise.reject(new Error("No FieldQueueProvider"));

// Outside the provider (nobody logged in, or a test of the routes alone) nothing is queued.
const FieldQueueContext = createContext<FieldQueueValue>({
  items: [],
  waiting: [],
  refused: [],
  online: true,
  loaded: true,
  enqueue: missingProvider,
  remove: missingProvider,
  keep: missingProvider,
});

export function useFieldQueue(): FieldQueueValue {
  return useContext(FieldQueueContext);
}

/**
 * The field queue of one account. Mount it with `key={accountId}`, so another account gets a
 * queue of its own. It sends from mount on, and again when the connection is back or the app is
 * visible again; then it also reads the store again, as another tab may have changed it.
 */
export function FieldQueueProvider({
  accountId,
  children,
}: {
  accountId: string;
  children: ReactNode;
}) {
  const queryClient = useQueryClient();
  const [items, setItems] = useState<FieldQueueItem[]>([]);
  const [loaded, setLoaded] = useState(false);
  const queue = useRef<Promise<FieldQueue> | null>(null);
  const storeRef = useRef<Promise<FieldQueueStore> | null>(null);
  // A failure of the queue goes to Sentry as the error alone: never an item or its body.
  const kick = () =>
    void queue.current?.then((current) => current.kick()).catch(captureHandledError);
  const { online, reportNetwork } = useConnection({ onBackOnline: kick });

  useEffect(() => {
    let closed = false;
    let version = 0;
    const opened = openFieldQueueStore().then((store) => {
      const refresh = () => {
        const mine = ++version;
        store
          .list(accountId)
          .then((list) => {
            if (!closed && mine === version) setItems(list);
          }, captureHandledError)
          .finally(() => {
            if (!closed) setLoaded(true);
          });
      };
      const created = createFieldQueue({
        store,
        send,
        locks: navigator.locks,
        onChange: refresh,
        onDone(item) {
          void Promise.all([
            refetchAppMap(queryClient),
            refetchRounds(queryClient),
            refetchDrainCheck(queryClient, item.subject.checkId),
          ]).catch(() => {});
        },
        onNetwork: reportNetwork,
        onLoggedOut: () => void refetchMe(queryClient),
      });
      return { store, queue: created, refresh };
    });
    storeRef.current = opened.then(({ store }) => store);
    // Reported through `queue.current` below; `keep` rejects to its caller.
    storeRef.current.catch(() => {});
    queue.current = opened.then(({ queue: created, refresh }) => {
      if (!closed) {
        refresh();
        void created.start(accountId).catch(captureHandledError);
      }
      return created;
    });
    // Without a store nothing is sent; `enqueue` and `remove` still reject to their caller.
    queue.current.catch((err: unknown) => {
      captureHandledError(err);
      if (!closed) setLoaded(true);
    });

    const onVisible = () => {
      if (document.visibilityState !== "visible") return;
      void opened.then(
        ({ refresh }) => refresh(),
        () => {},
      );
      kick();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      closed = true;
      queue.current = null;
      storeRef.current = null;
      document.removeEventListener("visibilitychange", onVisible);
      // The store closes once a send in progress has ended, as that send still writes to it.
      void opened.then(
        ({ store, queue: created }) => {
          created.stop();
          void created
            .kick()
            .catch(() => {})
            .finally(() => store.close());
        },
        () => {},
      );
    };
    // `kick` reads the ref; `reportNetwork` and the query client never change.
  }, [accountId]);

  const value = useMemo<FieldQueueValue>(
    () => ({
      items,
      waiting: items.filter((item) => item.state === "waiting"),
      refused: items.filter((item) => item.state === "refused"),
      online,
      loaded,
      async enqueue(item) {
        if (item.accountId !== accountId) throw new Error("The item belongs to another account");
        if (!queue.current) throw new Error("The field queue is closed");
        await (await queue.current).enqueue(item);
      },
      async remove(itemId) {
        if (!queue.current) throw new Error("The field queue is closed");
        await (await queue.current).remove(itemId);
      },
      async keep(copy) {
        if (copy.accountId !== accountId) throw new Error("The copy belongs to another account");
        if (!storeRef.current) throw new Error("The field queue is closed");
        await (await storeRef.current).keep(copy);
      },
    }),
    [items, online, loaded, accountId],
  );
  return <FieldQueueContext.Provider value={value}>{children}</FieldQueueContext.Provider>;
}
