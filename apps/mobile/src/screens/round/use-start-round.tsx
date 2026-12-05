import { useMe, useRunningRound } from "@padvinder/api-client";
import type { AppMapTransect } from "@padvinder/contracts";
import {
  BottomSheet,
  Button,
  captureHandledError,
  LocationIntroSheet,
  showToast,
} from "@padvinder/ui";
import { useRef, useState, type ReactNode } from "react";
import { useNavigate } from "react-router";
import { markLocationAllowed } from "../../hooks/location-allowed";
import { useConnection } from "../../hooks/use-connection";
import { useFieldQueue } from "../../lib/field-queue/field-queue-provider";
import { startRoundItem, stopRoundItem } from "../../lib/field-queue/field-writes";
import type { StartRoundRequest } from "@padvinder/contracts";
import { newId } from "../../lib/new-id";
import { useSafetyGate } from "../../safety/safety-gate";
import { locationIntroShown, markLocationIntroShown } from "../map/location-intro";
import { roundStoppedHere, stopIsWaiting, markRoundStopped } from "./use-reopen-running-round";

export const OFFLINE_START_TEXT = "Je bent offline. Start de ronde als je weer verbinding hebt.";
export const ROUND_NOT_STARTED_TEXT = "Je ronde is niet gestart. Probeer het opnieuw.";
export const OTHER_ROUND_NOT_STOPPED_TEXT = "Je ronde is niet gestopt. Probeer het opnieuw.";

type Running = { id: string; name: string };
type Step =
  | { kind: "running"; transect: AppMapTransect; running: Running }
  | { kind: "intro"; transect: AppMapTransect };

/**
 * Start ronde (design, "Start ronde"): the clearance, a running round of the person, the location
 * intro, the connection, then the start goes in the queue and the round screen opens. `sheet` is
 * the question or the intro that is open, if any.
 */
export function useStartRound(): { start(transect: AppMapTransect): void; sheet: ReactNode } {
  const navigate = useNavigate();
  const { requireClearance } = useSafetyGate();
  const accountId = useMe().data?.user.id;
  const runningQuery = useRunningRound();
  const { items, enqueue } = useFieldQueue();
  const { online } = useConnection();
  const [step, setStep] = useState<Step | null>(null);
  const busy = useRef(false);

  /** The person's running round: the server's, or a start still waiting in the queue. */
  const runningRound = (): Running | null => {
    const round = runningQuery.data?.round ?? null;
    if (
      round !== null &&
      round.endedAt === null &&
      !stopIsWaiting(items, round.id) &&
      !roundStoppedHere(items, round.id)
    ) {
      return { id: round.id, name: round.transectName };
    }
    for (const item of items) {
      if (item.kind !== "round.start" || item.state !== "waiting") continue;
      const id = (item.request.body as StartRoundRequest).id;
      if (!stopIsWaiting(items, id) && !roundStoppedHere(items, id)) {
        return { id, name: item.subject.transectName ?? "" };
      }
    }
    return null;
  };

  const begin = async (transect: AppMapTransect) => {
    if (!online) {
      showToast(OFFLINE_START_TEXT);
      return;
    }
    if (busy.current) return;
    busy.current = true;
    const id = newId();
    try {
      if (accountId === undefined) throw new Error("Not logged in");
      await enqueue(
        startRoundItem(
          accountId,
          { id, transectId: transect.id, startedAt: new Date().toISOString() },
          { roundId: id, transectName: transect.name },
        ),
      );
    } catch (err) {
      captureHandledError(err);
      showToast(ROUND_NOT_STARTED_TEXT);
      return;
    } finally {
      busy.current = false;
    }
    void navigate(`/round/${id}`);
  };

  const afterRunning = (transect: AppMapTransect) => {
    if (!locationIntroShown()) {
      setStep({ kind: "intro", transect });
      return;
    }
    void begin(transect);
  };

  const stopRunning = async (transect: AppMapTransect, running: Running) => {
    setStep(null);
    try {
      if (accountId === undefined) throw new Error("Not logged in");
      await enqueue(
        stopRoundItem(
          accountId,
          running.id,
          { endedAt: new Date().toISOString() },
          { roundId: running.id, transectName: running.name },
        ),
      );
    } catch (err) {
      captureHandledError(err);
      showToast(OTHER_ROUND_NOT_STOPPED_TEXT);
      return;
    }
    markRoundStopped(running.id);
    afterRunning(transect);
  };

  const start = (transect: AppMapTransect) =>
    requireClearance(() => {
      const running = runningRound();
      if (running !== null) setStep({ kind: "running", transect, running });
      else afterRunning(transect);
    });

  let sheet: ReactNode = null;
  if (step?.kind === "running") {
    const { transect, running } = step;
    sheet = (
      <BottomSheet
        title={`Je loopt nog ${running.name}. Wil je die ronde stoppen?`}
        onClose={() => setStep(null)}
      >
        <div className="flex flex-col gap-3 pt-3">
          <Button
            size="lg"
            className="h-14 text-lg"
            onClick={() => void stopRunning(transect, running)}
          >
            Stop die ronde
          </Button>
          <Button
            size="lg"
            variant="outline"
            className="h-14 text-lg"
            onClick={() => setStep(null)}
          >
            Annuleer
          </Button>
        </div>
      </BottomSheet>
    );
  } else if (step?.kind === "intro") {
    const { transect } = step;
    // The tap is the gesture the browser needs for its prompt; the round's watch then starts with
    // the permission answered.
    sheet = (
      <LocationIntroSheet
        onAccept={() => {
          markLocationIntroShown();
          setStep(null);
          navigator.geolocation?.getCurrentPosition(markLocationAllowed, () => {});
          void begin(transect);
        }}
        onDecline={() => {
          markLocationIntroShown();
          setStep(null);
          void begin(transect);
        }}
      />
    );
  }
  return { start, sheet };
}
