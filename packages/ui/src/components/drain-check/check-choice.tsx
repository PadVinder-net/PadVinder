import type { DrainCheckOutcome } from "@padvinder/contracts";
import { cn } from "../../lib/utils";

export type CheckChoiceProps = {
  municipalId: string;
  street: string | null;
  lastCheck: string;
  current?: DrainCheckOutcome;
  busy: boolean;
  /** The outcome being saved: its button shows a spinner. */
  pending?: DrainCheckOutcome | null;
  onAnimals(): void;
  onEmpty(): void;
  onFailed(): void;
};

export function CheckChoice({
  municipalId,
  street,
  lastCheck,
  current,
  busy,
  pending,
  onAnimals,
  onEmpty,
  onFailed,
}: CheckChoiceProps) {
  const choices: { outcome: DrainCheckOutcome; label: string; line: string; onClick(): void }[] = [
    {
      outcome: "animals",
      label: "Dieren",
      line: "Je vond levende of dode dieren.",
      onClick: onAnimals,
    },
    { outcome: "empty", label: "Leeg", line: "Je keek goed en vond niets.", onClick: onEmpty },
    {
      outcome: "failed",
      label: "Niet gelukt",
      line: "Je kon de put niet openen of niet goed bekijken.",
      onClick: onFailed,
    },
  ];
  return (
    <div className="flex flex-col gap-4 p-4">
      <div>
        <p className="text-lg font-semibold">Put {municipalId}</p>
        {street ? <p className="text-base">{street}</p> : null}
        <p className="text-sm text-muted-foreground">{lastCheck}</p>
      </div>
      <h2 className="text-xl font-semibold">Wat vond je in de put?</h2>
      <div className="flex flex-col gap-3">
        {choices.map((choice) => (
          <button
            key={choice.outcome}
            type="button"
            disabled={busy}
            aria-pressed={current === choice.outcome}
            onClick={choice.onClick}
            className={cn(
              "flex min-h-20 flex-col items-start justify-center rounded-xl border-2 px-4 py-3 text-left disabled:opacity-60",
              current === choice.outcome ? "border-foreground bg-muted" : "border-border bg-card",
            )}
          >
            <span className="flex items-center gap-2 text-lg font-semibold">
              {choice.label}
              {pending === choice.outcome ? (
                <span
                  role="status"
                  aria-label="Bezig met bewaren"
                  className="size-5 animate-spin rounded-full border-2 border-muted-foreground border-t-foreground"
                />
              ) : null}
            </span>
            <span className="text-sm text-muted-foreground">{choice.line}</span>
          </button>
        ))}
      </div>
    </div>
  );
}
