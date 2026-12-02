import type { AppMapDrain } from "@padvinder/contracts";
import { streetText } from "../../lib/drains";
import { ColorDot, MapSheet } from "./map-sheet";

export type DrainSheetProps = {
  drain: AppMapDrain;
  /** Given when the answer holds more than one organization. */
  organizationName?: string;
  onOpenTransect(id: string): void;
  onClose(): void;
  onHeight?(px: number): void;
};

export function DrainSheet({
  drain,
  organizationName,
  onOpenTransect,
  onClose,
  onHeight,
}: DrainSheetProps) {
  const title = `Put ${drain.municipalId}`;
  return (
    <MapSheet title={title} onClose={onClose} onHeight={onHeight}>
      <div className="flex flex-col gap-1 pb-2 text-base">
        {drain.street !== null && <p>{streetText(drain.street, drain.houseNumber)}</p>}
        {drain.type !== null && <p>{`Type: ${drain.type}`}</p>}
        {drain.transects.map((transect) =>
          transect.shown ? (
            <button
              key={transect.id}
              type="button"
              onClick={() => onOpenTransect(transect.id)}
              className="flex min-h-11 cursor-pointer items-center gap-2 rounded-md text-left font-medium text-primary focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none"
            >
              <ColorDot color={transect.color} />
              {`${transect.name} · ${transect.workingGroupName}`}
            </button>
          ) : (
            <p key={transect.id} className="flex min-h-8 items-center gap-2">
              <ColorDot color={null} />
              {`${transect.name} · ${transect.workingGroupName}`}
            </p>
          ),
        )}
        {organizationName !== undefined && <p className="text-gray-600">{organizationName}</p>}
      </div>
    </MapSheet>
  );
}
