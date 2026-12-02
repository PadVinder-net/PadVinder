import { useId } from "react";
import { streetText } from "../../lib/drains";
import type { LineDrain } from "../../lib/transect-drains";
import { TextButton } from "../text-button";

export type TransectDrainListProps = {
  heading: string;
  drains: (LineDrain & { alongLine?: boolean })[];
  /** `view`: ordered, numbers from 1. `onTransect`: ordered, with ✕. `along`: unordered, with Voeg toe. */
  mode: "view" | "onTransect" | "along";
  onRemove?(id: string): void;
  onAdd?(id: string): void;
};

export function TransectDrainList({
  heading,
  drains,
  mode,
  onRemove,
  onAdd,
}: TransectDrainListProps) {
  const headingId = useId();
  if (drains.length === 0) return null;
  const List = mode === "along" ? "ul" : "ol";
  return (
    <section className="flex flex-col gap-2">
      <h3 id={headingId} className="text-lg font-semibold">
        {heading}
      </h3>
      <List aria-labelledby={headingId} className="flex flex-col divide-y rounded-md border">
        {drains.map((drain, index) => (
          <li key={drain.id} className="flex items-center justify-between gap-2 px-3 py-2">
            <div className="flex min-w-0 flex-col">
              <span>
                {mode === "along" ? null : (
                  <span aria-hidden="true" data-testid="position" className="mr-2 tabular-nums">
                    {index + 1}.
                  </span>
                )}
                <strong>{drain.municipalId}</strong> {streetText(drain.street, drain.houseNumber)}
              </span>
              {drain.alongLine === false ? (
                <span className="font-medium text-destructive">
                  ligt niet meer langs het traject
                </span>
              ) : null}
            </div>
            {mode === "onTransect" ? (
              <TextButton
                aria-label={`Haal ${drain.municipalId} van het traject`}
                onClick={() => onRemove?.(drain.id)}
              >
                ✕
              </TextButton>
            ) : null}
            {mode === "along" ? (
              <TextButton
                aria-label={`Voeg ${drain.municipalId} toe`}
                onClick={() => onAdd?.(drain.id)}
              >
                Voeg toe
              </TextButton>
            ) : null}
          </li>
        ))}
      </List>
    </section>
  );
}
