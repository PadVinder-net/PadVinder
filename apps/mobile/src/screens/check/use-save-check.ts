import { useMe } from "@padvinder/api-client";
import type { DrainCheckContent } from "@padvinder/contracts";
import { showToast, type KnownCheck } from "@padvinder/ui";
import { useRef, useState } from "react";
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

/** How many history entries the check screen added on top of the one that opened it (its steps). */
export function stepDepthOf(state: unknown): number {
  const depth = (state as { depth?: unknown } | null)?.depth;
  return typeof depth === "number" ? depth : 0;
}

/**
 * Queues a check, a change or a removal, then leaves the screen and says so. A rejection (the
 * queue's storage failed) keeps the person on the screen with a message: nothing was saved.
 */
export function useSaveCheck(context: CheckContext) {
  const accountId = useMe().data?.user.id;
  const { enqueue } = useFieldQueue();
  const navigate = useNavigate();
  const location = useLocation();
  const depth = stepDepthOf(location.state);
  const [pending, setPending] = useState<DrainCheckContent["outcome"] | "remove" | null>(null);
  // Kept until a save works, so a second tap after a failure is the same check, never a second.
  const attempt = useRef<{ id: string; observedAt: string } | null>(null);

  const leave = () => navigate(-(depth + 1));

  async function queue(
    mark: DrainCheckContent["outcome"] | "remove",
    makeItem: () => Promise<FieldQueueItem>,
    done: string,
  ) {
    setPending(mark);
    try {
      await enqueue(await makeItem());
    } catch {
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
