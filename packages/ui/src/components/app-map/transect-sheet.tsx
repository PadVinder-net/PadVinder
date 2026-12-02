import type { AppMapTransect } from "@padvinder/contracts";
import { drainCountText } from "../../lib/drains";
import { formatLength } from "../../lib/format";
import { ColorDot, MapSheet } from "./map-sheet";

export type TransectSheetProps = {
  transect: AppMapTransect;
  /** Given when the answer holds more than one organization. */
  organizationName?: string;
  onClose(): void;
  onHeight?(px: number): void;
};

export function TransectSheet({
  transect,
  organizationName,
  onClose,
  onHeight,
}: TransectSheetProps) {
  const group = transect.workingGroup.name;
  return (
    <MapSheet
      title={
        <>
          <ColorDot color={transect.color} />
          <span className="min-w-0">{transect.name}</span>
        </>
      }
      label={transect.name}
      onClose={onClose}
      onHeight={onHeight}
    >
      <div className="flex flex-col gap-1 pb-2 text-base">
        <p>{transect.kind === "drain" ? `Puttenroute · ${group}` : group}</p>
        <p>{`${drainCountText(transect.drainCount)} · ${formatLength(transect.lengthM)}`}</p>
        {organizationName !== undefined && <p className="text-gray-600">{organizationName}</p>}
      </div>
    </MapSheet>
  );
}
