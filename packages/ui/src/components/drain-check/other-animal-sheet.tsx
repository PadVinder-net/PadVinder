import { normalizeOtherAnimalName, otherAnimalNameSchema } from "@padvinder/contracts";
import { useState } from "react";
import { BottomSheet } from "../field/bottom-sheet";

export type OtherAnimalEntry = {
  kind: "unknown" | "other";
  otherName?: string;
  label: string;
};

export type OtherAnimalSheetProps = {
  /** Most used first; `Onbekend` is shown first whatever its place here. */
  entries: OtherAnimalEntry[];
  /** The Dutch names of the active official species, which are never offered as an other animal. */
  speciesNames: string[];
  onPick(entry: OtherAnimalEntry): void;
  onClose(): void;
};

const rowClass =
  "flex min-h-14 w-full cursor-pointer items-center justify-between gap-3 py-2 text-left text-lg focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none";

export function OtherAnimalSheet({
  entries,
  speciesNames,
  onPick,
  onClose,
}: OtherAnimalSheetProps) {
  const [text, setText] = useState("");
  const typed = normalizeOtherAnimalName(text);
  const ordered = [
    ...entries.filter((entry) => entry.kind === "unknown"),
    ...entries.filter((entry) => entry.kind !== "unknown"),
  ];
  const shown = ordered.filter(
    (entry) => entry.kind === "unknown" || normalizeOtherAnimalName(entry.label).includes(typed),
  );
  const parsed = otherAnimalNameSchema.safeParse(text);
  const known = [...ordered.map((entry) => entry.label), ...speciesNames].some(
    (name) => normalizeOtherAnimalName(name) === typed,
  );
  const offer = typed !== "" && !known && parsed.success ? parsed.data : null;

  return (
    <BottomSheet
      title="Ander dier"
      onClose={onClose}
      fill
      header={
        <>
          <input
            type="search"
            value={text}
            onChange={(event) => setText(event.target.value)}
            placeholder="Zoek een dier"
            aria-label="Zoek een dier"
            className="mb-2 h-12 w-full rounded-lg border bg-background px-3 text-lg"
          />
          {/* Right under the field, so the keyboard never hides it. */}
          {offer !== null && (
            <button
              type="button"
              onClick={() => onPick({ kind: "other", otherName: offer, label: offer })}
              className={`${rowClass} border-b font-semibold`}
            >
              {`'${offer}' toevoegen als ander dier`}
            </button>
          )}
        </>
      }
    >
      <ul className="flex flex-col divide-y">
        {shown.map((entry) => (
          <li key={`${entry.kind}:${entry.otherName ?? ""}`}>
            <button
              type="button"
              aria-label={`Voeg ${entry.label} toe`}
              onClick={() => onPick(entry)}
              className={rowClass}
            >
              <span className={entry.kind === "unknown" ? "font-semibold" : undefined}>
                {entry.label}
              </span>
              <span aria-hidden className="text-2xl">
                +
              </span>
            </button>
          </li>
        ))}
      </ul>
    </BottomSheet>
  );
}
