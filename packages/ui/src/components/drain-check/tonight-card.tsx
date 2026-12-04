import type { AppMapTransect } from "@padvinder/contracts";
import { checkPersonText, lastCheckText } from "../../lib/drain-checks";
import { drainCountText } from "../../lib/drains";
import { formatLength, formatTime } from "../../lib/format";
import { ColorDot } from "../app-map/map-sheet";
import { StatusChip } from "./status-chip";

export type TonightCardProps = {
  transect: AppMapTransect;
  now: Date;
  onOpen(): void;
};

export function TonightCard({ transect, now, onOpen }: TonightCardProps) {
  const running = transect.runningRounds;
  return (
    <button
      type="button"
      onClick={onOpen}
      className="flex min-h-11 w-full cursor-pointer flex-col gap-1 rounded-lg border bg-white p-3 text-left focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none"
    >
      <span className="flex items-center justify-between gap-2">
        <span className="flex min-w-0 items-center gap-2 text-lg font-semibold">
          <ColorDot color={transect.color} />
          <span className="truncate">{transect.name}</span>
        </span>
        <StatusChip status={transect.checkStatus.status} />
      </span>
      <span className="text-base">{`${formatLength(transect.lengthM)} • ${drainCountText(transect.drainCount)}`}</span>
      {running.length > 0 ? (
        running.map((round) => (
          <span key={round.id} className="text-base text-gray-600">
            {`${checkPersonText(round.person)}, sinds ${formatTime(round.startedAt)}`}
          </span>
        ))
      ) : (
        <span className="text-base text-gray-600">
          {lastCheckText(transect.checkStatus.decidingAttemptAt, now)}
        </span>
      )}
    </button>
  );
}
