import { normalizeOtherAnimalName, otherAnimalNameSchema } from "@padvinder/contracts";
import { useState } from "react";
import { capitalizeFirst } from "../../lib/text";
import { BottomSheet } from "../field/bottom-sheet";

/** An official species without a default tile has `kind` `species` and its `speciesId`. */
export type OtherAnimalEntry = {
  kind: "unknown" | "other" | "species";
  otherName?: string;
  speciesId?: string;
  label: string;
};

export type OtherAnimalSheetProps = {
  /** Shown in the order given; `Onbekend` first whatever its place here. */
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
  const exact = ordered.find((entry) => normalizeOtherAnimalName(entry.label) === typed);
  const addOffer = (name: string) => onPick({ kind: "other", otherName: name, label: name });

  return (
    <BottomSheet
      title="Ander dier"
      onClose={onClose}
      fill
      header={
        <>
          {/* Return picks the typed animal, or adds it when it is not listed yet. */}
          <form
            onSubmit={(event) => {
              event.preventDefault();
              if (exact) onPick(exact);
              else if (offer !== null) addOffer(offer);
            }}
            className="relative mb-2"
          >
            <svg
              aria-hidden="true"
              viewBox="0 0 24 24"
              className="pointer-events-none absolute top-1/2 left-3 size-5 -translate-y-1/2 text-muted-foreground"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.5"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <circle cx="11" cy="11" r="7" />
              <path d="m20 20-4-4" />
            </svg>
            <input
              type="search"
              enterKeyHint="enter"
              value={text}
              onChange={(event) => setText(event.target.value)}
              placeholder="Zoek een dier"
              aria-label="Zoek een dier"
              className="h-12 w-full rounded-lg border bg-background pr-3 pl-10 text-lg"
            />
          </form>
          {/* Right under the field, so the keyboard never hides it. */}
          {offer !== null && (
            <button
              type="button"
              onClick={() => addOffer(offer)}
              className={`${rowClass} border-b font-semibold`}
            >
              <span>{`'${offer}' toevoegen als ander dier`}</span>
              <span aria-hidden className="text-2xl font-normal">
                +
              </span>
            </button>
          )}
        </>
      }
    >
      <ul className="flex flex-col divide-y">
        {shown.map((entry) => (
          <li key={`${entry.kind}:${entry.speciesId ?? entry.otherName ?? ""}`}>
            <button
              type="button"
              aria-label={`Voeg ${capitalizeFirst(entry.label)} toe`}
              onClick={() => onPick(entry)}
              className={rowClass}
            >
              <span>{capitalizeFirst(entry.label)}</span>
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
