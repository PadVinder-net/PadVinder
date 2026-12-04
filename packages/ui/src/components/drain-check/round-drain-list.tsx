import { checkResultText } from "../../lib/drain-checks";
import { streetText } from "../../lib/drains";
import type { RoundRow } from "../../lib/known-check";
import { cn } from "../../lib/utils";

export type RoundDrainListProps = {
  rows: RoundRow[];
  nextDrainId: string | null;
  now?: Date;
  onCheck(drainId: string): void;
  onEdit(checkId: string): void;
};

export function RoundDrainList({
  rows,
  nextDrainId,
  now = new Date(),
  onCheck,
  onEdit,
}: RoundDrainListProps) {
  return (
    <ol className="flex flex-col">
      {rows.map(({ drain, check }) => {
        const next = drain.id === nextDrainId;
        const street = drain.street === null ? null : streetText(drain.street, drain.houseNumber);
        return (
          <li
            key={drain.id}
            aria-current={next ? "step" : undefined}
            className={cn(
              "flex min-h-16 items-center gap-3 border-b px-3 py-2",
              next && "bg-muted ring-2 ring-foreground ring-inset",
            )}
          >
            <span
              aria-hidden="true"
              className="flex size-8 shrink-0 items-center justify-center rounded-full border text-sm font-semibold"
            >
              {drain.position ?? "+"}
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-base font-semibold whitespace-nowrap">{`Put ${drain.municipalId}`}</p>
              {street !== null && <p className="truncate text-sm text-gray-600">{street}</p>}
            </div>
            {check === null ? (
              <button
                type="button"
                onClick={() => onCheck(drain.id)}
                className="min-h-11 shrink-0 rounded-md bg-foreground px-4 text-base font-medium text-background focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none"
              >
                Controleer
              </button>
            ) : (
              <div className="flex shrink-0 items-center gap-1">
                <span className="max-w-[9rem] text-right text-base">{checkResultText(check)}</span>
                {new Date(check.mayChangeUntil) > now && (
                  <button
                    type="button"
                    aria-label={`Wijzig je controle van put ${drain.municipalId}`}
                    onClick={() => onEdit(check.id)}
                    className="min-h-11 min-w-11 rounded-md text-xl"
                  >
                    <span aria-hidden="true">✎</span>
                  </button>
                )}
              </div>
            )}
          </li>
        );
      })}
    </ol>
  );
}
