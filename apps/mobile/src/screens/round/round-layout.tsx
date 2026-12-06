import {
  apiErrorCode,
  forgetRunningRound,
  useAppMap,
  useRound,
  useSpecies,
} from "@padvinder/api-client";
import type { AppMapDrain, RoundDetail, StartRoundRequest } from "@padvinder/contracts";
import { Button, showToast } from "@padvinder/ui";
import { useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Outlet,
  useBlocker,
  useLocation,
  useNavigate,
  useOutletContext,
  useParams,
} from "react-router";
import { usePosition, type PositionState } from "../../hooks/use-position";
import { useWakeLock } from "../../hooks/use-wake-lock";
import { useFieldQueue } from "../../lib/field-queue/field-queue-provider";
import type { FieldQueueItem } from "../../lib/field-queue/queue-item";
import { knownChecks } from "../../lib/known-checks";
import { findDrain } from "../map/map-data";
import type { CheckContext } from "./round-context";
import type { SummaryEntryState } from "./round-summary-screen";
import { roundView, type RoundView } from "./round-view";
import { roundStoppedHere, stopIsWaiting } from "./use-reopen-running-round";
import type { RoundEntryState } from "./use-start-round";
import { Spinner } from "../../components/spinner";

const frame = "flex h-[calc(100dvh-var(--connection-bar-height,0px))] flex-col bg-background";

/** While the queue still holds the round's start, its answer is asked again this often. */
const START_RETRY_MS = 1000;

/**
 * After a position that did not come (`unavailable`), the watch starts again this long after:
 * the wake lock keeps the page visible, so nothing else would start it in a round.
 */
export const POSITION_RETRY_MS = 30_000;

/** What `RoundLayout` gives the round screen and the summary; the check screen reads its part. */
export type RoundContext = CheckContext & {
  roundId: string;
  detail: RoundDetail;
  view: RoundView;
  position: CheckContext["position"] & { state: PositionState; start(): void };
  /** The drain as the app's map knows it, for its sheet. */
  appDrain(id: string): AppMapDrain | null;
  /** The queue as the round shows it: with the sent checks its answer does not show yet. */
  items: FieldQueueItem[];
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

type SentCheck = { item: FieldQueueItem; dataUpdatedAt: number };

/** Whether the round's answer shows a check that left the queue. */
function answered(sent: SentCheck, detail: RoundDetail | undefined, dataUpdatedAt: number) {
  if (sent.item.kind === "drainCheck.create") {
    const checkId = sent.item.subject.checkId;
    return detail?.checks.some((check) => check.id === checkId) ?? false;
  }
  // A change or a removal: the first answer that came in after it left.
  return dataUpdatedAt !== sent.dataUpdatedAt;
}

/**
 * The round's waiting checks that left the queue as sent, kept until the round's answer shows
 * them: the queue drops a sent check before that answer arrives, and a check that vanished from
 * the list would be checked twice. A failed refetch keeps them until a later answer.
 */
function useSentChecks(
  roundId: string,
  items: FieldQueueItem[],
  query: { data: RoundDetail | undefined; dataUpdatedAt: number; refetch(): Promise<unknown> },
): FieldQueueItem[] {
  const { data, dataUpdatedAt, refetch } = query;
  const [tracked, setTracked] = useState({ items, sent: [] as SentCheck[] });
  let sent = tracked.sent;
  if (tracked.items !== items) {
    const present = new Set(items.map((item) => item.id));
    const gone = tracked.items.filter(
      (item) => item.state === "waiting" && belongsToRound(item, roundId) && !present.has(item.id),
    );
    sent = [
      ...tracked.sent.filter((kept) => !present.has(kept.item.id)),
      ...gone.map((item) => ({ item, dataUpdatedAt })),
    ];
    setTracked({ items, sent });
  }
  const kept = useMemo(
    () => sent.filter((check) => !answered(check, data, dataUpdatedAt)),
    [sent, data, dataUpdatedAt],
  );

  const asked = useRef(new Set<string>());
  useEffect(() => {
    const fresh = kept.filter((check) => !asked.current.has(check.item.id));
    if (fresh.length === 0) return;
    for (const check of fresh) asked.current.add(check.item.id);
    void refetch();
  }, [kept, refetch]);
  const released = kept.length !== sent.length;
  useEffect(() => {
    if (!released) return;
    setTracked((current) => ({
      ...current,
      sent: current.sent.filter((check) => !answered(check, data, dataUpdatedAt)),
    }));
  }, [released, data, dataUpdatedAt]);

  return useMemo(() => kept.map((check) => check.item), [kept]);
}

function Loading() {
  return <Spinner label="Laden" className={`${frame} items-center`} />;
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
  // Loaded with the round, so a check opened after the connection dropped has its species: the
  // round keeps working offline once open (design, "The round").
  useSpecies();
  const { items, loaded } = useFieldQueue();
  const sent = useSentChecks(roundId, items, query);
  const queryClient = useQueryClient();
  const { state: positionState, start: startWatch, latest, waitForFix } = usePosition();
  useWakeLock(true);

  // The permission was asked at Start ronde; the watch stops while the app is hidden. After
  // "Niet nu" there it waits for a tap on Mijn locatie.
  const entryState = useLocation().state as RoundEntryState | null;
  const [declined, setDeclined] = useState(entryState?.locationDeclined === true);
  const start = useCallback(() => {
    setDeclined(false);
    startWatch();
  }, [startWatch]);
  useEffect(() => {
    if (declined) return;
    const onVisible = () => {
      if (document.visibilityState === "visible") startWatch();
    };
    startWatch();
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [declined, startWatch]);
  useEffect(() => {
    if (declined || positionState.status !== "unavailable") return;
    const timer = setTimeout(() => {
      if (document.visibilityState === "visible") startWatch();
    }, POSITION_RETRY_MS);
    return () => clearTimeout(timer);
  }, [declined, positionState.status, startWatch]);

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
  else if (stopIsWaiting(items, roundId) || roundStoppedHere(items, roundId)) {
    exit = { reason: "stopped" };
  } else if (detail?.round.endedAt) {
    exit = {
      reason: "ended",
      toast:
        detail.round.endedBy === "system"
          ? `Je ronde op ${detail.transect.name} is automatisch gestopt.`
          : "Je ronde is gestopt.",
    };
  } else if (detail === undefined && notFound && loaded && !startWaiting) {
    exit = { reason: "unknown" };
  }
  const exitReason = exit?.reason ?? null;
  const exitToast = exit?.toast;
  useEffect(() => {
    if (exitReason === null || leaving.current) return;
    // Offline, a cached running round must not open this one again.
    forgetRunningRound(queryClient, roundId);
    if (exitToast !== undefined) showToast(exitToast);
    leaveRound();
  }, [exitReason, exitToast, leaveRound, queryClient, roundId]);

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
    const now = new Date();
    const checks = knownChecks(detail.checks, shownItems, now);
    return {
      roundId,
      organizationId: detail.round.organizationId,
      home: `/round/${roundId}`,
      detail,
      view: roundView(detail, shownItems, now),
      items: shownItems,
      position: { state: positionState, start, latest, waitForFix },
      appDrain,
      drain: (id) => appDrain(id) ?? roundDrains.find((drain) => drain.id === id) ?? null,
      check: (id) => checks.find((check) => check.id === id) ?? null,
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

  // After the last drain of the route was checked, the summary opens by itself once the check
  // screen returned to the round. Only on a drain route (the maintainer, 6 December 2026); every
  // round is on one in v1, and the round's answer has no `kind` yet: issue #101.
  const pathname = useLocation().pathname;
  const lastNext = useRef<string | null | undefined>(undefined);
  const [allCheckedPending, setAllCheckedPending] = useState(false);
  useEffect(() => {
    if (context === null) return;
    const { nextDrainId, checkedCount, total } = context.view;
    if (lastNext.current && nextDrainId === null && total > 0 && checkedCount === total) {
      setAllCheckedPending(true);
    }
    lastNext.current = nextDrainId;
  }, [context]);
  useEffect(() => {
    if (!allCheckedPending || pathname !== `/round/${roundId}`) return;
    setAllCheckedPending(false);
    void navigate(`/round/${roundId}/summary`, {
      state: { allChecked: true } satisfies SummaryEntryState,
    });
  }, [allCheckedPending, pathname, roundId, navigate]);

  if (exit !== null) return <Loading />;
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
          <p role="alert">Je ronde kan nu niet laden.</p>
          <Button size="lg" className="h-14 text-lg" onClick={() => void query.refetch()}>
            Probeer opnieuw
          </Button>
          <Button size="lg" variant="outline" className="h-14 text-lg" onClick={() => leaveRound()}>
            Terug
          </Button>
        </div>
      );
    }
    return <Loading />;
  }
  return (
    <div className="bg-background">
      <Outlet context={context} />
    </div>
  );
}
