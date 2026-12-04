import type { AppMapTransect } from "@padvinder/contracts";
import { drainCountText } from "../../lib/drains";
import { checkPersonText, lastCheckText } from "../../lib/drain-checks";
import { formatLength, formatTime } from "../../lib/format";
import { StatusChip } from "../drain-check/status-chip";
import { ColorDot, MapSheet } from "./map-sheet";

export type TransectSheetProps = {
  transect: AppMapTransect;
  /** Given when the answer holds more than one organization. */
  organizationName?: string;
  /** The moment ages are read against; defaults to the present. */
  now?: Date;
  /** Without it the sheet has no Start ronde button. */
  onStartRound?(): void;
  onClose(): void;
  onHeight?(px: number): void;
};

export function TransectSheet({
  transect,
  organizationName,
  now = new Date(),
  onStartRound,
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
          <StatusChip status={transect.checkStatus.status} />
        </>
      }
      label={transect.name}
      onClose={onClose}
      onHeight={onHeight}
      footer={
        transect.kind === "drain" &&
        onStartRound && (
          <button
            type="button"
            onClick={onStartRound}
            className="mt-2 min-h-14 w-full cursor-pointer rounded-md bg-foreground px-4 text-lg font-semibold text-background focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none"
          >
            Start ronde
          </button>
        )
      }
    >
      <div className="flex flex-col gap-1 pb-2 text-base">
        <p>{transect.kind === "drain" ? `Puttenroute · ${group}` : group}</p>
        <p>{`${drainCountText(transect.drainCount)} · ${formatLength(transect.lengthM)}`}</p>
        {transect.runningRounds.length > 0 ? (
          transect.runningRounds.map((round) => (
            <p
              key={round.id}
            >{`${checkPersonText(round.person)}, sinds ${formatTime(round.startedAt)}`}</p>
          ))
        ) : (
          <p>{lastCheckText(transect.checkStatus.decidingAttemptAt, now)}</p>
        )}
        {organizationName !== undefined && <p className="text-gray-600">{organizationName}</p>}
      </div>
    </MapSheet>
  );
}
