import { RoundDrainRow } from "./round-drain-list";
import { Button } from "../ui/button";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "../ui/collapsible";
import type { RoundRow, RoundSummaryModel } from "../../lib/known-check";
import { scrollShadowClass, useScrollShadow } from "../scroll-shadow/use-scroll-shadow";

export type RoundSummaryProps = {
  summary: RoundSummaryModel;
  /** The checked drains, as rows of the round's list. */
  rows: RoundRow[];
  /** The route's color, for the markers. */
  color: string | null;
  speciesName(id: string): string;
  now?: Date;
  /** Opened by itself after the last drain was checked, not by Stop ronde. */
  allChecked?: boolean;
  /** Whether the list of checks is unfolded; folded by default. */
  listOpen?: boolean;
  onToggleList?(): void;
  onBack(): void;
  onConfirm(): void;
  onEdit(checkId: string): void;
};

const bigButton = "h-14 flex-1 text-base font-semibold";

const drainsText = (n: number) => `${n} ${n === 1 ? "put" : "putten"}`;

const aliveDeadText = (alive: number, dead: number) =>
  [alive > 0 ? `${alive} levend` : null, dead > 0 ? `${dead} dood` : null]
    .filter((part) => part !== null)
    .join(", ");

/** Fills the height it is given: the text and the list scroll, Terug and Bevestig stay at the
 *  bottom with the scroll shadow above them. */
export function RoundSummary({
  summary,
  rows,
  color,
  speciesName,
  now = new Date(),
  allChecked = false,
  listOpen = false,
  onToggleList,
  onBack,
  onConfirm,
  onEdit,
}: RoundSummaryProps) {
  const { scroller, content, top, bottom } = useScrollShadow();
  const counts = [
    { label: "Leeg", n: summary.empty },
    { label: "Niet gelukt", n: summary.failed },
  ].filter(({ n }) => n > 0);
  const totals = summary.animalTotals.filter((total) => total.alive > 0 || total.dead > 0);
  const alive = totals.reduce((sum, total) => sum + total.alive, 0);
  const dead = totals.reduce((sum, total) => sum + total.dead, 0);
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="relative min-h-0 flex-1">
        <div ref={top} aria-hidden="true" className={scrollShadowClass.top} />
        <div ref={scroller} className="h-full overflow-y-auto">
          <div ref={content} className="flex flex-col gap-4 py-3">
            <div className="px-3 text-base">
              <p>
                {allChecked ? "Je hebt alle putten gecontroleerd." : "Je stopt je ronde."} Goed
                gedaan!
              </p>
              <p>Kijk of alles klopt en tik dan op Bevestig.</p>
            </div>
            {totals.length > 0 && (
              <section aria-label="Dieren per soort" className="px-3">
                <h2 className="text-lg font-semibold">Dieren</h2>
                <ul className="text-base">
                  {totals.map((total) => (
                    <li key={total.key} className="flex justify-between gap-2">
                      <span>
                        {total.kind === "species"
                          ? speciesName(total.speciesId ?? "")
                          : total.kind === "other"
                            ? (total.otherName ?? "")
                            : "Onbekend"}
                      </span>
                      <span>{aliveDeadText(total.alive, total.dead)}</span>
                    </li>
                  ))}
                  <li className="mt-1 flex justify-between gap-2 border-t pt-1 font-semibold">
                    <span>Totaal</span>
                    <span>{`in ${drainsText(summary.animals)}, ${aliveDeadText(alive, dead)}`}</span>
                  </li>
                </ul>
              </section>
            )}
            <ul className="flex flex-col gap-1 px-3">
              {counts.map(({ label, n }) => (
                <li key={label} className="flex items-baseline justify-between gap-2">
                  <span className="text-lg font-semibold">{label}</span>
                  <span className="text-base">{drainsText(n)}</span>
                </li>
              ))}
              {summary.notChecked > 0 && (
                <li className="text-base">{`Nog niet gecontroleerd: ${summary.notChecked}`}</li>
              )}
            </ul>
            <Collapsible
              open={listOpen}
              onOpenChange={() => onToggleList?.()}
              className="group border-t"
            >
              <CollapsibleTrigger className="flex min-h-14 w-full items-center justify-between gap-2 px-3 text-left text-base font-medium focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none">
                {`Bekijk alle controles (${rows.length})`}
                <svg
                  aria-hidden="true"
                  viewBox="0 0 24 24"
                  className="size-5 shrink-0 transition-transform group-data-[state=open]:rotate-180"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <path d="m6 9 6 6 6-6" />
                </svg>
              </CollapsibleTrigger>
              <CollapsibleContent>
                <ul className="flex flex-col border-t">
                  {rows.map((row) => (
                    <li key={row.drain.id} className="border-b">
                      <div className="flex min-h-16 items-center gap-3 px-3 py-2">
                        <RoundDrainRow
                          row={row}
                          color={color}
                          dimChecked={false}
                          now={now}
                          onEdit={onEdit}
                        />
                      </div>
                    </li>
                  ))}
                </ul>
              </CollapsibleContent>
            </Collapsible>
          </div>
        </div>
      </div>
      <div className="relative flex shrink-0 gap-3 bg-background p-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))]">
        <div ref={bottom} aria-hidden="true" className={scrollShadowClass.aboveFooter} />
        <Button type="button" size="lg" variant="outline" onClick={onBack} className={bigButton}>
          Terug
        </Button>
        <Button type="button" size="lg" onClick={onConfirm} className={bigButton}>
          Bevestig
        </Button>
      </div>
    </div>
  );
}
