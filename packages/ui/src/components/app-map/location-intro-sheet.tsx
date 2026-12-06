import { Button } from "../ui/button";
import { MapSheet } from "./map-sheet";

export type LocationIntroSheetProps = {
  onAccept(): void;
  onDecline(): void;
  onHeight?(px: number): void;
};

/** Shown before the browser's own prompt, on the first tap on "Mijn locatie". */
export function LocationIntroSheet({ onAccept, onDecline, onHeight }: LocationIntroSheetProps) {
  return (
    <MapSheet title="Mijn locatie" onClose={onDecline} onHeight={onHeight}>
      <div className="flex flex-col gap-3 pb-2">
        <p className="text-base">
          PadVinder laat zien waar je staat. Je locatie wordt alleen bewaard bij een putcontrole.
        </p>
        <Button type="button" onClick={onAccept} className="h-12 text-base">
          Toon mijn locatie
        </Button>
        <Button type="button" variant="outline" onClick={onDecline} className="h-12 text-base">
          Niet nu
        </Button>
      </div>
    </MapSheet>
  );
}
