import { useState } from "react";
import { ConfirmDialog } from "../confirm-dialog";
import { Button } from "../ui/button";
import { BottomSheet } from "./bottom-sheet";

export type RefusedItem = {
  id: string;
  kind: "check" | "round";
  /** "Put {putnummer}" or "Ronde op {traject}". */
  label: string;
  /** The time of the action, like "21:05". */
  time: string;
  /** "Dieren", "Leeg" or "Niet gelukt"; absent for a round, or a removed check. */
  outcome?: string;
  reason: string;
};

export type RefusedItemsSheetProps = {
  items: RefusedItem[];
  onRemove(id: string): void;
  onClose(): void;
};

/** The rounds and checks the server refused; each is removed only after a question. */
export function RefusedItemsSheet({ items, onRemove, onClose }: RefusedItemsSheetProps) {
  const [asking, setAsking] = useState<RefusedItem | null>(null);
  return (
    <BottomSheet title="Niet bewaard" onClose={onClose}>
      <ul className="flex flex-col divide-y">
        {items.map((item) => (
          <li key={item.id} className="flex items-center justify-between gap-3 py-3">
            <div className="flex min-w-0 flex-col gap-1">
              <span className="text-lg font-semibold">
                {[item.label, item.time, item.outcome].filter(Boolean).join(" · ")}
              </span>
              <span className="text-base">{item.reason}</span>
            </div>
            <Button
              size="lg"
              variant="outline"
              className="h-11 shrink-0 text-base"
              onClick={() => setAsking(item)}
            >
              Verwijder
            </Button>
          </li>
        ))}
      </ul>
      <ConfirmDialog
        open={asking !== null}
        title={
          asking?.kind === "round"
            ? "Weet je zeker dat je deze ronde verwijdert?"
            : "Weet je zeker dat je deze controle verwijdert?"
        }
        text="Hij is niet bewaard."
        confirmLabel="Verwijder"
        destructive
        onConfirm={() => {
          if (asking !== null) onRemove(asking.id);
          setAsking(null);
        }}
        onCancel={() => setAsking(null)}
      />
    </BottomSheet>
  );
}
