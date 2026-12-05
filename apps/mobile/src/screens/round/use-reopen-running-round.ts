import { useRunningRound } from "@padvinder/api-client";
import { createContext, useContext, useEffect } from "react";
import { useLocation, useNavigate } from "react-router";
import { stopRoundPath } from "../../lib/field-queue/field-writes";
import { useFieldQueue } from "../../lib/field-queue/field-queue-provider";
import type { FieldQueueItem } from "../../lib/field-queue/queue-item";
import { isNetworkFailure } from "../../lib/network-failure";

// The rounds stopped with Bevestig in this tab, also across a reload. The server may still call
// one running for a moment after its stop left the queue; it must not open again then.
const STOPPED_KEY = "padvinder.stopped-rounds";

function readStopped(): string[] {
  try {
    const stored: unknown = JSON.parse(sessionStorage.getItem(STOPPED_KEY) ?? "[]");
    return Array.isArray(stored) ? stored.filter((id) => typeof id === "string") : [];
  } catch {
    return [];
  }
}

export function markRoundStopped(roundId: string): void {
  try {
    sessionStorage.setItem(STOPPED_KEY, JSON.stringify([...readStopped(), roundId].slice(-20)));
  } catch {
    // Without storage the queued stop still keeps the round closed until it is sent.
  }
}

export function wasStoppedHere(roundId: string): boolean {
  return readStopped().includes(roundId);
}

export function stopIsWaiting(items: readonly FieldQueueItem[], roundId: string): boolean {
  return items.some(
    (item) =>
      item.kind === "round.stop" &&
      item.state === "waiting" &&
      item.request.path === stopRoundPath(roundId),
  );
}

/** True while Vanavond should say that the round goes on once the connection is back. */
export const RunningRoundOfflineContext = createContext(false);

export function useRunningRoundOffline(): boolean {
  return useContext(RunningRoundOfflineContext);
}

/**
 * Opens the round screen by itself when the person has a running round: on mount, when the app
 * comes to the front, and when the connection is back (design, "Back in the app"). Not for a
 * round whose stop waits in the queue or was confirmed here. Returns whether the question failed
 * on the network while a running round may exist, for Vanavond's offline line.
 */
export function useReopenRunningRound(): { offline: boolean } {
  const query = useRunningRound();
  const { items } = useFieldQueue();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const { refetch } = query;

  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState === "visible") void refetch({ cancelRefetch: false });
    };
    const onOnline = () => void refetch();
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("online", onOnline);
    return () => {
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("online", onOnline);
    };
  }, [refetch]);

  const round = query.data?.round ?? null;
  const reopenable =
    round !== null &&
    round.endedAt === null &&
    !stopIsWaiting(items, round.id) &&
    !wasStoppedHere(round.id);
  // Only on an answer that is not on its way again, so a cached one does not open the round.
  const open = reopenable && !query.isFetching && !pathname.startsWith("/round/");
  const roundId = round?.id;
  useEffect(() => {
    if (open && roundId !== undefined) void navigate(`/round/${roundId}`);
  }, [open, roundId, navigate]);

  const failure = query.error ?? query.failureReason;
  const offline =
    failure !== null && isNetworkFailure(failure) && (query.data === undefined || reopenable);
  return { offline };
}
