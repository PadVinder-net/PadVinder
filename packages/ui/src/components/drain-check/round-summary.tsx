import { checkResultText } from "../../lib/drain-checks";
import type { KnownCheck, RoundSummaryModel } from "../../lib/known-check";

export type RoundSummaryProps = {
  summary: RoundSummaryModel;
  checks: { check: KnownCheck; municipalId: string }[];
  speciesName(id: string): string;
  now?: Date;
  onBack(): void;
  onConfirm(): void;
  onEdit(checkId: string): void;
};

const bigButton =
  "min-h-14 flex-1 rounded-md px-4 text-base font-semibold focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none";

export function RoundSummary({
  summary,
  checks,
  speciesName,
  now = new Date(),
  onBack,
  onConfirm,
  onEdit,
}: RoundSummaryProps) {
  const counts = [
    { label: "Dieren", n: summary.animals },
    { label: "Leeg", n: summary.empty },
    { label: "Niet gelukt", n: summary.failed },
  ];
  return (
    <div className="flex flex-col gap-4 p-3">
      <ul className="flex flex-col gap-1 text-base">
        {counts.map(({ label, n }) => (
          <li key={label} className="flex justify-between">
            <span>{label}</span>
            <span className="font-semibold">{n}</span>
          </li>
        ))}
        {summary.notChecked > 0 && <li>{`Nog niet gecontroleerd: ${summary.notChecked}`}</li>}
      </ul>
      {summary.animalTotals.length > 0 && (
        <section aria-label="Dieren per soort">
          <h2 className="text-lg font-semibold">Dieren</h2>
          <ul className="text-base">
            {summary.animalTotals.map((total) => (
              <li key={total.key} className="flex justify-between gap-2">
                <span>
                  {total.kind === "species"
                    ? speciesName(total.speciesId ?? "")
                    : total.kind === "other"
                      ? (total.otherName ?? "")
                      : "Onbekend"}
                </span>
                <span>
                  {[
                    total.alive > 0 ? `${total.alive} levend` : null,
                    total.dead > 0 ? `${total.dead} dood` : null,
                  ]
                    .filter((part) => part !== null)
                    .join(", ")}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}
      <ul className="flex flex-col">
        {checks.map(({ check, municipalId }) => (
          <li key={check.id} className="flex min-h-12 items-center justify-between gap-2 border-b">
            <span className="text-base font-semibold">{`Put ${municipalId}`}</span>
            <span className="flex items-center gap-1 text-base">
              {checkResultText(check)}
              {new Date(check.mayChangeUntil) > now && (
                <button
                  type="button"
                  aria-label={`Wijzig je controle van put ${municipalId}`}
                  onClick={() => onEdit(check.id)}
                  className="min-h-11 min-w-11 rounded-md text-xl"
                >
                  <span aria-hidden="true">✎</span>
                </button>
              )}
            </span>
          </li>
        ))}
      </ul>
      <div className="flex gap-3">
        <button type="button" onClick={onBack} className={`${bigButton} border`}>
          Terug naar de ronde
        </button>
        <button
          type="button"
          onClick={onConfirm}
          className={`${bigButton} bg-foreground text-background`}
        >
          Bevestig
        </button>
      </div>
    </div>
  );
}
