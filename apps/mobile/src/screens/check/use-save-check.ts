import { useMe } from "@padvinder/api-client";
import type { DrainCheckContent } from "@padvinder/contracts";
import { captureHandledError, showToast, type KnownCheck } from "@padvinder/ui";
import { useEffect, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router";
import { takeCheckPosition } from "../../hooks/check-position";
import {
  changeCheckItem,
  createCheckItem,
  removeCheckItem,
} from "../../lib/field-queue/field-writes";
import { useFieldQueue } from "../../lib/field-queue/field-queue-provider";
import type { FieldQueueItem } from "../../lib/field-queue/queue-item";
import { newId } from "../../lib/new-id";
import type { CheckContext } from "../round/round-context";

export const CHECK_NOT_SAVED_TEXT = "Je controle is niet bewaard. Probeer het opnieuw.";

type DrainRef = { id: string; municipalId: string };

type StepState = { depth: number; first: boolean };

/** How many history entries the check screen added on top of the one that opened it (its steps). */
export function stepDepthOf(state: unknown): number {
  const depth = (state as { depth?: unknown } | null)?.depth;
  return typeof depth === "number" ? depth : 0;
}

/**
 * The state of the next step's history entry: one step deeper, and whether the entry that opened
 * the screen was the first of the history.
 */
export function nextStepState(state: unknown, location: { key: string }): StepState {
  const depth = stepDepthOf(state);
  const first = depth === 0 ? isFirstEntry(location.key) : (state as StepState).first;
  return { depth: depth + 1, first };
}

function isFirstEntry(key: string): boolean {
  return key === "default";
}

/**
 * Leaves the check screen once, past its steps, to the screen that opened it. With no entry to go
 * back to (a deep link, a reload) it goes to `home` instead. `left` is true once the screen was
 * left or unmounted: a save still waiting for its position must then not queue or navigate.
 */
export function useLeave(home: string) {
  const navigate = useNavigate();
  const location = useLocation();
  const left = useRef(false);
  const latest = useRef({ location, navigate, home });
  latest.current = { location, navigate, home };
  useEffect(() => {
    left.current = false;
    return () => {
      left.current = true;
    };
  }, []);
  return {
    left,
    leave() {
      if (left.current) return;
      left.current = true;
      const { location, navigate, home } = latest.current;
      const depth = stepDepthOf(location.state);
      const idx = (window.history.state as { idx?: unknown } | null)?.idx;
      const atStart =
        typeof idx === "number"
          ? idx - depth <= 0
          : depth === 0
            ? isFirstEntry(location.key)
            : (location.state as StepState).first;
      if (atStart) void navigate(home, { replace: true });
      else void navigate(-(depth + 1));
    },
  };
}

/**
 * Queues a check, a change or a removal, then leaves the screen and says so. A rejection (the
 * queue's storage failed) keeps the person on the screen with a message: nothing was saved.
 */
export function useSaveCheck(context: CheckContext) {
  const accountId = useMe().data?.user.id;
  const { enqueue } = useFieldQueue();
  const { leave, left } = useLeave(context.home);
  const [pending, setPending] = useState<DrainCheckContent["outcome"] | "remove" | null>(null);
  // Kept until a save works, so a second tap after a failure is the same check, never a second.
  const attempt = useRef<{ id: string; observedAt: string } | null>(null);

  async function queue(
    mark: DrainCheckContent["outcome"] | "remove",
    makeItem: () => Promise<FieldQueueItem>,
    done: string,
  ) {
    setPending(mark);
    try {
      const item = await makeItem();
      // Left while the position was awaited: the person gave the check up.
      if (left.current) return;
      await enqueue(item);
    } catch (err) {
      captureHandledError(err);
      setPending(null);
      showToast(CHECK_NOT_SAVED_TEXT);
      return;
    }
    attempt.current = null;
    leave();
    showToast(done);
  }

  const account = () => {
    if (accountId === undefined) throw new Error("Not logged in");
    return accountId;
  };
  const roundPart = (roundId: string | null) => (roundId === null ? {} : { roundId });

  return {
    pending,
    leave,
    /** A new check. The ID and the moment are those of the first tap. */
    async save(drain: DrainRef, content: DrainCheckContent) {
      attempt.current ??= { id: newId(), observedAt: new Date().toISOString() };
      const { id, observedAt } = attempt.current;
      await queue(
        content.outcome,
        async () => {
          const location = await takeCheckPosition(context.position, Date.now());
          return createCheckItem(
            account(),
            { id, drainId: drain.id, roundId: context.roundId, observedAt, location, ...content },
            {
              checkId: id,
              drainId: drain.id,
              municipalId: drain.municipalId,
              outcome: content.outcome,
              ...roundPart(context.roundId),
            },
          );
        },
        `Controle van put ${drain.municipalId} is bewaard.`,
      );
    },
    async change(check: KnownCheck, drain: DrainRef, content: DrainCheckContent) {
      await queue(
        content.outcome,
        async () =>
          changeCheckItem(account(), check.id, content, {
            checkId: check.id,
            drainId: drain.id,
            municipalId: drain.municipalId,
            outcome: content.outcome,
            ...roundPart(check.roundId),
          }),
        `Controle van put ${drain.municipalId} is gewijzigd.`,
      );
    },
    async remove(check: KnownCheck, drain: DrainRef) {
      await queue(
        "remove",
        async () =>
          removeCheckItem(account(), check.id, {
            checkId: check.id,
            drainId: drain.id,
            municipalId: drain.municipalId,
            outcome: check.outcome,
            ...roundPart(check.roundId),
          }),
        `Controle van put ${drain.municipalId} is verwijderd.`,
      );
    },
  };
}
