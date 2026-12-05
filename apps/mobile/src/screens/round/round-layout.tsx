import { apiErrorCode, useAppMap, useRound } from "@padvinder/api-client";
import type { AppMapDrain, RoundDetail, StartRoundRequest } from "@padvinder/contracts";
import { Button, showToast } from "@padvinder/ui";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Outlet, useBlocker, useNavigate, useOutletContext, useParams } from "react-router";
import { usePosition, type PositionState } from "../../hooks/use-position";
import { useWakeLock } from "../../hooks/use-wake-lock";
import { useFieldQueue } from "../../lib/field-queue/field-queue-provider";
import type { FieldQueueItem } from "../../lib/field-queue/queue-item";
import { findDrain } from "../map/map-data";
import type { CheckContext } from "./round-context";
import { roundView, type RoundView } from "./round-view";
import { stopIsWaiting, wasStoppedHere } from "./use-reopen-running-round";

const frame = "flex h-[calc(100dvh-var(--connection-bar-height,0px))] flex-col bg-background";

/** While the queue still holds the round's start, its answer is asked again this often. */
const START_RETRY_MS = 1000;

/** What `RoundLayout` gives the round screen and the summary; the check screen reads its part. */
export type RoundContext = CheckContext & {
  roundId: string;
  detail: RoundDetail;
  view: RoundView;
  position: CheckContext["position"] & { state: PositionState; start(): void };
  /** The drain as the app's map knows it, for its sheet. */
  appDrain(id: string): AppMapDrain | null;
  /** Leaves the round screen for Vanavond, past the block on leaving. */
  leaveRound(state?: unknown): void;
};

export function useRoundContext(): RoundContext {
  return useOutletContext<RoundContext>();
}

const instructionsKey = (roundId: string) => `padvinder.instructions-seen.${roundId}`;

function readInstructionsSeen(roundId: string): Set<string> {
  try {
    const stored: unknown = JSON.parse(sessionStorage.getItem(instructionsKey(roundId)) ?? "[]");
    return new Set(Array.isArray(stored) ? stored.filter((type) => typeof type === "string") : []);
  } catch {
    return new Set();
  }
}

function writeInstructionsSeen(roundId: string, seen: Set<string>) {
  try {
    sessionStorage.setItem(instructionsKey(roundId), JSON.stringify([...seen]));
  } catch {
    // Without storage the instruction shows again after a reload; nothing is lost.
  }
}

function belongsToRound(item: FieldQueueItem, roundId: string): boolean {
  return item.kind.startsWith("drainCheck.") && item.subject.roundId === roundId;
}

/**
 * The round's waiting checks that just left the queue, kept until the round's next answer is in:
 * the queue drops a sent check before the server's answer with it arrives, and the list must not
 * lose it in between.
 */
function useSentChecks(
  roundId: string,
  items: FieldQueueItem[],
  refetch: () => Promise<unknown>,
): FieldQueueItem[] {
  const [tracked, setTracked] = useState({ items, held: [] as FieldQueueItem[] });
  let held = tracked.held;
  if (tracked.items !== items) {
    const present = new Set(items.map((item) => item.id));
    const gone = tracked.items.filter(
      (item) => item.state === "waiting" && belongsToRound(item, roundId) && !present.has(item.id),
    );
    held = [...tracked.held.filter((item) => !present.has(item.id)), ...gone];
    setTracked({ items, held });
  }
  const asked = useRef(new Set<string>());
  useEffect(() => {
    const fresh = held.filter((item) => !asked.current.has(item.id));
    if (fresh.length === 0) return;
    for (const item of fresh) asked.current.add(item.id);
    void refetch().finally(() =>
      setTracked((current) => ({
        ...current,
        held: current.held.filter((item) => !fresh.includes(item)),
      })),
    );
  }, [held, refetch]);
  return held;
}

function Spinner() {
  return (
    <div role="status" aria-label="Laden" className={`${frame} items-center justify-center`}>
      <span
        aria-hidden="true"
        className="size-8 animate-spin rounded-full border-4 border-gray-300 border-t-primary"
      />
    </div>
  );
}

/**
 * Around the round screen, its summary and its checks: the round and the queue, the wake lock,
 * the position watch, and the block on leaving. Leaving goes only through Stop ronde, or happens
 * by itself when the round ended or its start was refused (design, "The round").
 */
export function RoundLayout() {
  const { roundId = "" } = useParams();
  const navigate = useNavigate();
  const query = useRound(roundId);
  const appMap = useAppMap().data;
  const { items } = useFieldQueue();
  const sent = useSentChecks(roundId, items, query.refetch);
  const { state: positionState, start, latest, waitForFix } = usePosition();
  useWakeLock(true);

  // The permission was asked at Start ronde; the watch stops while the app is hidden.
  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState === "visible") start();
    };
    start();
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [start]);

  const leaving = useRef(false);
  const inRound = (pathname: string) =>
    pathname === `/round/${roundId}` || pathname.startsWith(`/round/${roundId}/`);
  const blocker = useBlocker(
    ({ nextLocation }) => !leaving.current && !inRound(nextLocation.pathname),
  );
  // The back gesture does nothing here.
  useEffect(() => {
    if (blocker.state === "blocked") blocker.reset();
  }, [blocker]);

  const leaveRound = useCallback(
    (state?: unknown) => {
      leaving.current = true;
      void navigate("/", { replace: true, state });
    },
    [navigate],
  );

  const startItem = items.find(
    (item) =>
      item.kind === "round.start" && (item.request.body as StartRoundRequest).id === roundId,
  );
  const startWaiting = startItem?.state === "waiting";
  const detail = query.data;
  const notFound = query.isError && apiErrorCode(query.error) === "not_found";

  let exit: { reason: string; toast?: string } | null = null;
  if (startItem?.state === "refused") exit = { reason: "refused" };
  else if (stopIsWaiting(items, roundId) || wasStoppedHere(roundId)) exit = { reason: "stopped" };
  else if (detail?.round.endedAt) {
    exit = {
      reason: "ended",
      toast:
        detail.round.endedBy === "system"
          ? `Je ronde op ${detail.transect.name} is automatisch gestopt.`
          : "Je ronde is gestopt.",
    };
  } else if (detail === undefined && notFound && !startWaiting) exit = { reason: "unknown" };
  const exitReason = exit?.reason ?? null;
  const exitToast = exit?.toast;
  useEffect(() => {
    if (exitReason === null || leaving.current) return;
    if (exitToast !== undefined) showToast(exitToast);
    leaveRound();
  }, [exitReason, exitToast, leaveRound]);

  // The round is not on the server before its start is: ask again until it is.
  const waitForStart = startWaiting && detail === undefined;
  const { refetch } = query;
  useEffect(() => {
    if (!waitForStart) return;
    const timer = setInterval(() => void refetch(), START_RETRY_MS);
    return () => clearInterval(timer);
  }, [waitForStart, refetch]);

  const [instructionsSeen] = useState(() => readInstructionsSeen(roundId));
  const shownItems = useMemo(() => [...sent, ...items], [sent, items]);
  const context = useMemo<RoundContext | null>(() => {
    if (detail === undefined) return null;
    const roundDrains = [...detail.drains, ...detail.extraDrains];
    const appDrain = (id: string) => (appMap ? (findDrain(appMap, id)?.drain ?? null) : null);
    return {
      roundId,
      organizationId: detail.round.organizationId,
      home: `/round/${roundId}`,
      detail,
      view: roundView(detail, shownItems, new Date()),
      position: { state: positionState, start, latest, waitForFix },
      appDrain,
      drain: (id) => appDrain(id) ?? roundDrains.find((drain) => drain.id === id) ?? null,
      instructionsSeen,
      markInstructionSeen(type) {
        instructionsSeen.add(type);
        writeInstructionsSeen(roundId, instructionsSeen);
      },
      leaveRound,
    };
  }, [
    detail,
    appMap,
    roundId,
    shownItems,
    positionState,
    start,
    latest,
    waitForFix,
    instructionsSeen,
    leaveRound,
  ]);

  if (exit !== null) return <Spinner />;
  if (context === null) {
    if (startWaiting) {
      return (
        <div role="status" className={`${frame} items-center justify-center p-4 text-lg`}>
          Ronde wordt gestart…
        </div>
      );
    }
    if (query.isError) {
      return (
        <div className={`${frame} items-start gap-4 p-4 text-lg`}>
          <p role="alert">De ronde kan nu niet laden. Probeer het later opnieuw.</p>
          <Button size="lg" className="h-14 text-lg" onClick={() => void query.refetch()}>
            Probeer opnieuw
          </Button>
          <Button size="lg" variant="outline" className="h-14 text-lg" onClick={() => leaveRound()}>
            Terug
          </Button>
        </div>
      );
    }
    return <Spinner />;
  }
  return (
    <div className="bg-background">
      <Outlet context={context} />
    </div>
  );
}
