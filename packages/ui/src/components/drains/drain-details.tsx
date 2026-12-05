import type { DrainCheckStatus } from "@padvinder/contracts";
import type { ReactNode } from "react";
import { failedAttemptText, lastCheckAgeText } from "../../lib/drain-checks";
import { transectsText } from "../../lib/drains";
import { cn } from "../../lib/utils";
import { StatusChip } from "../drain-check/status-chip";

export type DrainDetailsProps = {
  drain: {
    type: string | null;
    transectNames: string[];
    checkStatus: DrainCheckStatus;
    /** Shown as `Controles dit seizoen` when given (the drain page, not the popup). */
    seasonCheckCount?: number;
    /** Shown as `Ver van een straat` when true. */
    farFromStreet?: boolean;
  };
  /** The moment the ages are counted from; a story fixes it. */
  now?: Date;
  className?: string;
};

/** A drain's details as a grid of name and value, in the popup on the map and on the drain page. */
export function DrainDetails({ drain, now = new Date(), className }: DrainDetailsProps) {
  const failedAttempt = failedAttemptText(drain.checkStatus, now);
  return (
    <dl
      className={cn(
        "grid grid-cols-[auto_minmax(0,1fr)] items-baseline gap-x-4 gap-y-1",
        className,
      )}
    >
      {drain.type !== null && <Detail name="Type">{drain.type}</Detail>}
      <Detail name="Trajecten">{transectsText(drain.transectNames)}</Detail>
      <Detail name="Status">
        <StatusChip status={drain.checkStatus.status} />
      </Detail>
      <Detail name="Laatste controle">
        {lastCheckAgeText(drain.checkStatus.lastCheckedAt, now)}
      </Detail>
      {failedAttempt !== null && <Detail name="Laatste poging">{failedAttempt}</Detail>}
      {drain.seasonCheckCount !== undefined && (
        <Detail name="Controles dit seizoen">{drain.seasonCheckCount}</Detail>
      )}
      {drain.farFromStreet === true && <Detail name="Ver van een straat">Ja</Detail>}
    </dl>
  );
}

function Detail({ name, children }: { name: string; children: ReactNode }) {
  return (
    <>
      <dt className="text-muted-foreground">{name}</dt>
      <dd>{children}</dd>
    </>
  );
}
