import type { TransectSummary } from "@padvinder/contracts";
import { lastCheckText, runningRoundText } from "../../lib/drain-checks";
import { formatLength } from "../../lib/format";
import { cn } from "../../lib/utils";
import { StatusChip } from "../drain-check/status-chip";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "../ui/table";

export type TransectTableProps = {
  transects: TransectSummary[];
  /** The moment the ages are counted from; a story fixes it. */
  now?: Date;
  hoveredId: string | null;
  onHover(id: string | null): void;
  onOpen(id: string): void;
};

function YesNo({ yes }: { yes: boolean }) {
  return (
    <>
      <span aria-hidden="true">{yes ? "✓" : "✗"}</span>
      <span className="sr-only">{yes ? "ja" : "nee"}</span>
    </>
  );
}

/**
 * A drain route's status: the chip, then who walks it now, or the age of the check that decides it.
 * In the table's Status column and under the title of the transect's page.
 */
export function RouteStatusSummary({
  transect,
  now = new Date(),
}: {
  transect: Pick<TransectSummary, "checkStatus" | "runningRounds">;
  now?: Date;
}) {
  const { status, decidingAttemptAt } = transect.checkStatus;
  return (
    <div className="flex flex-col items-start gap-1">
      <StatusChip status={status} />
      {transect.runningRounds.length > 0
        ? transect.runningRounds.map((round) => <p key={round.id}>{runningRoundText(round)}</p>)
        : decidingAttemptAt !== null && <p>{lastCheckText(decidingAttemptAt, now)}</p>}
    </div>
  );
}

export function TransectTable({
  transects,
  now = new Date(),
  hoveredId,
  onHover,
  onOpen,
}: TransectTableProps) {
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>Naam</TableHead>
          <TableHead>Puttenroute</TableHead>
          <TableHead>Werkgroep</TableHead>
          <TableHead>Putten</TableHead>
          <TableHead>Lengte</TableHead>
          <TableHead>Actief</TableHead>
          <TableHead>Status</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {transects.map((transect) => {
          const hovered = transect.id === hoveredId;
          return (
            <TableRow
              key={transect.id}
              tabIndex={0}
              data-hovered={hovered ? "true" : undefined}
              onMouseEnter={() => onHover(transect.id)}
              onMouseLeave={() => onHover(null)}
              onClick={() => onOpen(transect.id)}
              onKeyDown={(event) => {
                if (event.key === "Enter") onOpen(transect.id);
              }}
              className={cn(
                "cursor-pointer focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none",
                hovered && "bg-accent",
                !transect.active && "text-muted-foreground",
              )}
            >
              <TableCell className="font-medium">
                <span
                  aria-hidden="true"
                  className="mr-2 inline-block size-3 rounded-full align-middle"
                  style={{ backgroundColor: transect.color }}
                />
                {transect.name}
              </TableCell>
              <TableCell>{transect.kind === "drain" ? <YesNo yes /> : null}</TableCell>
              <TableCell>{transect.workingGroup.name}</TableCell>
              <TableCell>{transect.drainCount}</TableCell>
              <TableCell>{formatLength(transect.lengthM)}</TableCell>
              <TableCell>
                <YesNo yes={transect.active} />
              </TableCell>
              <TableCell>
                {transect.kind === "drain" ? (
                  <RouteStatusSummary transect={transect} now={now} />
                ) : null}
              </TableCell>
            </TableRow>
          );
        })}
      </TableBody>
    </Table>
  );
}
