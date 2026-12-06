import { useEffect, useRef } from "react";
import { Button } from "../ui/button";
import { EditCheckButton, mayChangeCheck } from "./edit-check-button";
import { DrainMarker } from "../map/drain-marker";
import { PULSE_MS } from "../map/pulse";
import { checkResultText, failureReasonLabel } from "../../lib/drain-checks";
import { streetText } from "../../lib/drains";
import type { RoundRow } from "../../lib/known-check";
import { cn } from "../../lib/utils";

export type RoundDrainListProps = {
  rows: RoundRow[];
  nextDrainId: string | null;
  /** The route's color, for the markers: the same as on the map. */
  color: string | null;
  /** Set anew on each tap of a drain, here or on the map: its row grows briefly and back. */
  pulse?: { drainId: string } | null;
  now?: Date;
  onTap?(drainId: string): void;
  onCheck(drainId: string): void;
  onEdit(checkId: string): void;
};

export function RoundDrainList({
  rows,
  nextDrainId,
  color,
  pulse = null,
  now = new Date(),
  onTap,
  onCheck,
  onEdit,
}: RoundDrainListProps) {
  const rowElements = useRef(new Map<string, HTMLLIElement>());
  // The next drain is highlighted, and scrolled into view when it changes.
  useEffect(() => {
    if (nextDrainId === null) return;
    rowElements.current.get(nextDrainId)?.scrollIntoView({ block: "nearest" });
  }, [nextDrainId]);
  useEffect(() => {
    if (pulse === null) return;
    const row = rowElements.current.get(pulse.drainId);
    if (!row) return;
    row.scrollIntoView({ block: "nearest" });
    row.animate([{ scale: "1" }, { scale: "1.04" }, { scale: "1" }], {
      duration: PULSE_MS,
      easing: "ease-in-out",
    });
  }, [pulse]);
  return (
    <ol className="flex flex-col">
      {rows.map(({ drain, check }) => {
        const next = drain.id === nextDrainId;
        return (
          <li
            key={drain.id}
            ref={(element) => {
              if (element) rowElements.current.set(drain.id, element);
              else rowElements.current.delete(drain.id);
            }}
            aria-current={next ? "step" : undefined}
            className={cn("border-b", next && "bg-foreground")}
          >
            {/* The highlight: black behind the rounded corners, so no white shows there. */}
            <div
              className={cn(
                "flex min-h-16 items-center gap-3 px-3 py-2",
                next && "rounded-lg bg-muted ring-2 ring-foreground ring-inset",
              )}
            >
              <RoundDrainRow
                row={{ drain, check }}
                next={next}
                color={color}
                now={now}
                onCheck={onCheck}
                onEdit={onEdit}
                {...(onTap ? { onTap } : {})}
              />
            </div>
          </li>
        );
      })}
    </ol>
  );
}

export type RoundDrainRowProps = {
  row: RoundRow;
  /** Drawn as the next drain: the larger marker. The row's own highlight is the list's. */
  next?: boolean;
  /** The route's color, for the marker: the same as on the map. */
  color: string | null;
  /** Greys out the name and street of a checked drain, as the round's list does. */
  dimChecked?: boolean;
  now?: Date;
  /** Without it, the drain's name is no button. */
  onTap?(drainId: string): void;
  /** Without it, an unchecked drain shows no Controleer. */
  onCheck?(drainId: string): void;
  onEdit(checkId: string): void;
};

/** One drain of a round: its marker, name and street, and its check or Controleer. Used in the
 *  round's list and in the summary. */
export function RoundDrainRow({
  row: { drain, check },
  next = false,
  color,
  dimChecked = true,
  now = new Date(),
  onTap,
  onCheck,
  onEdit,
}: RoundDrainRowProps) {
  const street = drain.street === null ? null : streetText(drain.street, drain.houseNumber);
  const dim = dimChecked && check !== null;
  const name = (
    <>
      <DrainMarker
        drain={{
          variant: "numbered",
          color,
          ...(drain.position === null ? {} : { number: drain.position }),
          next,
        }}
      />
      <span className="min-w-0 flex-1">
        <span
          className={cn("block text-base font-semibold whitespace-nowrap", dim && "text-gray-400")}
        >{`Put ${drain.municipalId}`}</span>
        {street !== null && (
          <span className={cn("block truncate text-sm", dim ? "text-gray-300" : "text-gray-600")}>
            {street}
          </span>
        )}
      </span>
    </>
  );
  return (
    <>
      {onTap ? (
        <button
          type="button"
          onClick={() => onTap(drain.id)}
          className="flex min-w-0 flex-1 items-center gap-2 self-stretch text-left focus-visible:outline-none"
        >
          {name}
        </button>
      ) : (
        <div className="flex min-w-0 flex-1 items-center gap-2">{name}</div>
      )}
      {check === null ? (
        onCheck ? (
          <Button
            type="button"
            onClick={() => onCheck(drain.id)}
            className="h-11 shrink-0 text-base"
          >
            Controleer
          </Button>
        ) : null
      ) : (
        <div className="flex shrink-0 items-center gap-1">
          <span className="max-w-[9rem] text-right text-base">
            {check.outcome === "failed" && check.failureReason
              ? failureReasonLabel(check.failureReason)
              : checkResultText(check)}
          </span>
          {mayChangeCheck(check, now) && (
            <EditCheckButton municipalId={drain.municipalId} onClick={() => onEdit(check.id)} />
          )}
        </div>
      )}
    </>
  );
}
