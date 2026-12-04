import { BottomSheet } from "../field/bottom-sheet";
import { Button } from "../ui/button";

export type SafetyTestActionSheetProps = {
  onStart(): void;
  onLater(): void;
};

/** Shown when a drain check needs a safety clearance the person does not have yet. */
export function SafetyTestActionSheet({ onStart, onLater }: SafetyTestActionSheetProps) {
  return (
    <BottomSheet title="Veiligheidstoets" onClose={onLater}>
      <p className="text-lg">
        Doe eerst de veiligheidstoets. Je mag putten pas controleren als je de toets van dit seizoen
        hebt gedaan.
      </p>
      <div className="mt-4 flex flex-col gap-3">
        <Button type="button" onClick={onStart} className="h-14 text-lg">
          Start de toets
        </Button>
        <Button type="button" variant="outline" onClick={onLater} className="h-14 text-lg">
          Niet nu
        </Button>
      </div>
    </BottomSheet>
  );
}
