import { getRunningRoundQueryKey, useRunningRound } from "@padvinder/api-client";
import type { StartRoundRequest } from "@padvinder/contracts";
import { useQueryClient } from "@tanstack/react-query";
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

function writeStopped(roundIds: string[]): void {
  try {
    sessionStorage.setItem(STOPPED_KEY, JSON.stringify(roundIds.slice(-20)));
  } catch {
    // Without storage the queued stop still keeps the round closed until it is sent.
  }
}

export function markRoundStopped(roundId: string): void {
  writeStopped([...readStopped(), roundId]);
}

export function wasStoppedHere(roundId: string): boolean {
  return readStopped().includes(roundId);
}

function stopIn(
  items: readonly FieldQueueItem[],
  roundId: string,
  state: FieldQueueItem["state"],
): boolean {
  return items.some(
    (item) =>
      item.kind === "round.stop" &&
      item.state === state &&
      item.request.path === stopRoundPath(roundId),
  );
}

export function stopIsWaiting(items: readonly FieldQueueItem[], roundId: string): boolean {
  return stopIn(items, roundId, "waiting");
}

/**
 * Stopped with Bevestig here, and the server did not refuse that stop: a refused stop (a check
 * newer than the stop, say) leaves the round running.
 */
export function roundStoppedHere(items: readonly FieldQueueItem[], roundId: string): boolean {
  return wasStoppedHere(roundId) && !stopIn(items, roundId, "refused");
}

/** Forgets the rounds whose stop was refused, also once that refused item is removed. */
function forgetRefusedStops(items: readonly FieldQueueItem[]): void {
  const stopped = readStopped();
  const kept = stopped.filter((roundId) => !stopIn(items, roundId, "refused"));
  if (kept.length !== stopped.length) writeStopped(kept);
}

export type OwnRunningRound = { id: string; name: string; startedAt: string };

/**
 * The person's running round: the server's, or a start still waiting in the queue, in both cases
 * unless its stop waits in the queue or was confirmed here.
 */
export function ownRunningRound(
  round: { id: string; endedAt: string | null; startedAt: string; transectName: string } | null,
  items: readonly FieldQueueItem[],
): OwnRunningRound | null {
  if (
    round !== null &&
    round.endedAt === null &&
    !stopIsWaiting(items, round.id) &&
    !roundStoppedHere(items, round.id)
  ) {
    return { id: round.id, name: round.transectName, startedAt: round.startedAt };
  }
  for (const item of items) {
    if (item.kind !== "round.start" || item.state !== "waiting") continue;
    const body = item.request.body as StartRoundRequest;
    if (!stopIsWaiting(items, body.id) && !roundStoppedHere(items, body.id)) {
      return { id: body.id, name: item.subject.transectName ?? "", startedAt: body.startedAt };
    }
  }
  return null;
}

/** True while Vanavond should say that the round goes on once the connection is back. */
export const RunningRoundOfflineContext = createContext(false);

export function useRunningRoundOffline(): boolean {
  return useContext(RunningRoundOfflineContext);
}

/**
 * Opens the round screen by itself when the person has a running round: on mount, when the app
 * comes to the front, and when the connection is back (design, "Back in the app"). Not for a
 * round whose stop waits in the queue or was confirmed here. Returns whether the question could
 * not reach the server while a running round may exist, for Vanavond's offline line.
 */
export function useReopenRunningRound(): { offline: boolean } {
  const query = useRunningRound();
  const queryClient = useQueryClient();
  const { items, loaded } = useFieldQueue();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const { refetch } = query;

  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState === "visible") void refetch({ cancelRefetch: false });
    };
    // A failed first question may be waiting out its retry delay (up to seconds): ask at once.
    const onOnline = () =>
      void queryClient.cancelQueries({ queryKey: getRunningRoundQueryKey() }).then(() => refetch());
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("online", onOnline);
    return () => {
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("online", onOnline);
    };
  }, [refetch, queryClient]);

  useEffect(() => forgetRefusedStops(items), [items]);

  const round = query.data?.round ?? null;
  const running =
    round !== null &&
    round.endedAt === null &&
    !stopIsWaiting(items, round.id) &&
    !roundStoppedHere(items, round.id);
  // Only on an answer that is not on its way again or waiting for a connection (paused), so a
  // cached one does not open the round, and only once the queue was read: before that a waiting
  // stop is not known.
  const open = running && loaded && query.fetchStatus === "idle" && !pathname.startsWith("/round/");
  const roundId = round?.id;
  useEffect(() => {
    if (open && roundId !== undefined) void navigate(`/round/${roundId}`);
  }, [open, roundId, navigate]);

  const failure = query.error ?? query.failureReason;
  const noConnection =
    query.fetchStatus === "paused" || (failure !== null && isNetworkFailure(failure));
  const offline = noConnection && (query.data === undefined || running);
  return { offline };
}
