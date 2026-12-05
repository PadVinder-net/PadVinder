import type { AppMapDrain } from "@padvinder/contracts";
import { ageText, lastAttemptText } from "../../lib/drain-checks";
import { streetText } from "../../lib/drains";
import { formatTime } from "../../lib/format";
import type { KnownCheck } from "../../lib/known-check";
import { EditCheckButton, mayChangeCheck } from "../drain-check/edit-check-button";
import { StatusChip } from "../drain-check/status-chip";
import { ColorDot, MapSheet, type MapSheetProps } from "./map-sheet";

export type DrainSheetProps = {
  drain: AppMapDrain;
  /** Given when the answer holds more than one organization. */
  organizationName?: string;
  /** The moment the sheet reads ages and change windows against; defaults to the present. */
  now?: Date;
  /** The person's own checks of this drain, as the screens know them. */
  ownChecks?: KnownCheck[];
  /** Without it the sheet has no Controleer button. */
  onCheck?(): void;
  onEditCheck?(checkId: string): void;
  /** Without it the drain's routes are plain text, as on the round screen. */
  onOpenTransect?(id: string): void;
  onClose(): void;
  onHeight?(px: number): void;
  placement?: MapSheetProps["placement"];
};

export function DrainSheet({
  drain,
  organizationName,
  now = new Date(),
  ownChecks = [],
  onCheck,
  onEditCheck,
  onOpenTransect,
  onClose,
  onHeight,
  placement,
}: DrainSheetProps) {
  const title = `Put ${drain.municipalId}`;
  const attempt = lastAttemptText(drain.checkStatus, now);
  return (
    <MapSheet
      title={
        <>
          <span className="min-w-0">{title}</span>
          <StatusChip status={drain.checkStatus.status} />
        </>
      }
      label={title}
      onClose={onClose}
      onHeight={onHeight}
      placement={placement}
      footer={
        onCheck && (
          <button
            type="button"
            onClick={onCheck}
            className="mt-2 min-h-14 w-full cursor-pointer rounded-md bg-foreground px-4 text-lg font-semibold text-background focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none"
          >
            Controleer
          </button>
        )
      }
    >
      <div className="flex flex-col gap-1 pb-2 text-base">
        {drain.street !== null && <p>{streetText(drain.street, drain.houseNumber)}</p>}
        {drain.type !== null && <p>{`Type: ${drain.type}`}</p>}
        {drain.transects.map((transect) =>
          transect.shown && onOpenTransect ? (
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
              <ColorDot color={transect.shown ? transect.color : null} />
              {`${transect.name} · ${transect.workingGroupName}`}
            </p>
          ),
        )}
        <p>
          {drain.checkStatus.lastCheckedAt === null
            ? "Nog niet gecontroleerd"
            : `Laatste controle: ${ageText(drain.checkStatus.lastCheckedAt, now)}`}
        </p>
        {attempt !== null && <p>{attempt}</p>}
        {ownChecks
          .filter((check) => mayChangeCheck(check, now))
          .map((check) => (
            <p key={check.id} className="flex items-center gap-1">
              {`Jouw controle van ${formatTime(check.observedAt)}`}
              <EditCheckButton
                municipalId={drain.municipalId}
                onClick={() => onEditCheck?.(check.id)}
              />
            </p>
          ))}
        {organizationName !== undefined && <p className="text-gray-600">{organizationName}</p>}
      </div>
    </MapSheet>
  );
}
