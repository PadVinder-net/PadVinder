import { useMe, useSpecies } from "@padvinder/api-client";
import { captureHandledError, RoundSummary, showToast } from "@padvinder/ui";
import { useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router";
import { stopRoundItem } from "../../lib/field-queue/field-writes";
import { useFieldQueue } from "../../lib/field-queue/field-queue-provider";
import { useRoundContext } from "./round-layout";
import { markRoundStopped } from "./use-reopen-running-round";

export const ROUND_NOT_STOPPED_TEXT = "Je ronde is niet gestopt. Probeer het opnieuw.";

/** What the summary reads from the address when the round opened it after the last check. */
export type SummaryEntryState = {
  allChecked?: true;
  listOpen?: boolean;
  /** Kept when the fold replaces the entry, which gives it a new key. */
  firstEntry?: true;
};

/** What Vanavond reads from the address after a stop with checks still waiting. */
export type StoppedRoundState = { waitingChecks: number };

/**
 * The summary after Stop ronde. Bevestig queues the stop with the moment of the tap and leaves
 * the round; when the queue cannot store it, the person stays here and the same moment is sent
 * on the next tap.
 */
export function RoundSummaryScreen() {
  const { roundId, detail, view, leaveRound } = useRoundContext();
  const navigate = useNavigate();
  const location = useLocation();
  const entryState = location.state as SummaryEntryState | null;
  const firstEntry = location.key === "default" || entryState?.firstEntry === true;
  const accountId = useMe().data?.user.id;
  const species = useSpecies().data?.species ?? [];
  const { enqueue, waiting, online } = useFieldQueue();
  const endedAt = useRef<string | null>(null);
  const busy = useRef(false);
  const [failed, setFailed] = useState(false);

  const back = () => {
    // Opened by a link to the summary itself: there is no round screen behind it.
    if (firstEntry) void navigate(`/round/${roundId}`, { replace: true });
    else void navigate(-1);
  };

  const confirm = async () => {
    if (busy.current) return;
    busy.current = true;
    endedAt.current ??= new Date().toISOString();
    try {
      if (accountId === undefined) throw new Error("Not logged in");
      await enqueue(
        stopRoundItem(
          accountId,
          roundId,
          { endedAt: endedAt.current },
          { roundId, transectName: detail.transect.name },
        ),
      );
    } catch (err) {
      captureHandledError(err);
      busy.current = false;
      setFailed(true);
      return;
    }
    markRoundStopped(roundId);
    const waitingChecks = waiting.filter((item) => item.kind.startsWith("drainCheck.")).length;
    if (!online && waitingChecks > 0) {
      leaveRound({ waitingChecks } satisfies StoppedRoundState);
    } else {
      leaveRound();
      showToast("Je ronde is gestopt.");
    }
  };

  return (
    <div className="flex h-[calc(100dvh-var(--connection-bar-height,0px))] flex-col">
      <header className="border-b px-3 py-2">
        <h1 className="truncate text-lg font-semibold">{detail.transect.name}</h1>
      </header>
      {failed ? (
        <p role="alert" className="px-3 pt-3 text-base font-medium text-destructive">
          {ROUND_NOT_STOPPED_TEXT}
        </p>
      ) : null}
      <RoundSummary
        summary={view.summary}
        rows={view.rows.filter((row) => row.check !== null)}
        color={detail.transect.color}
        allChecked={entryState?.allChecked === true}
        listOpen={entryState?.listOpen === true}
        onToggleList={() =>
          // In the address's state, so the list is as it was after editing a check and coming back.
          void navigate(location, {
            replace: true,
            state: {
              ...entryState,
              listOpen: entryState?.listOpen !== true,
              ...(firstEntry ? { firstEntry: true } : {}),
            } satisfies SummaryEntryState,
          })
        }
        speciesName={(id) => species.find((candidate) => candidate.id === id)?.dutchName ?? ""}
        onBack={back}
        onConfirm={() => void confirm()}
        onEdit={(checkId) => void navigate(`/round/${roundId}/checks/${checkId}/edit`)}
      />
    </div>
  );
}
