import type { DrainCheckStatus } from "@padvinder/contracts";
import { failedAttemptText, lastCheckAgeText } from "../../lib/drain-checks";
import { streetText, transectsText } from "../../lib/drains";
import { cn } from "../../lib/utils";
import { StatusChip } from "../drain-check/status-chip";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "../ui/table";

export type DrainTableProps = {
  drains: {
    id: string;
    municipalId: string;
    street: string | null;
    houseNumber: string | null;
    transectNames: string[];
    checkStatus: DrainCheckStatus;
    seasonCheckCount: number;
  }[];
  /** The moment the ages are counted from; a story fixes it. */
  now?: Date;
  hoveredId: string | null;
  selectedId: string | null;
  onHover(id: string | null): void;
  onSelect(id: string): void;
};

export function DrainTable({
  drains,
  now = new Date(),
  hoveredId,
  selectedId,
  onHover,
  onSelect,
}: DrainTableProps) {
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>Putnummer</TableHead>
          <TableHead>Straat</TableHead>
          <TableHead>Trajecten</TableHead>
          <TableHead>Status</TableHead>
          <TableHead>Laatste controle</TableHead>
          <TableHead>Controles dit seizoen</TableHead>
          <TableHead>Laatste poging</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {drains.map((drain) => {
          const selected = drain.id === selectedId;
          const hovered = drain.id === hoveredId;
          return (
            <TableRow
              key={drain.id}
              tabIndex={0}
              aria-selected={selected}
              data-hovered={hovered ? "true" : undefined}
              onMouseEnter={() => onHover(drain.id)}
              onMouseLeave={() => onHover(null)}
              onClick={() => onSelect(drain.id)}
              onKeyDown={(event) => {
                if (event.key === "Enter") onSelect(drain.id);
              }}
              className={cn(
                "cursor-pointer focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none",
                (hovered || selected) && "bg-accent",
              )}
            >
              <TableCell className="font-medium">{drain.municipalId}</TableCell>
              <TableCell>{streetText(drain.street, drain.houseNumber)}</TableCell>
              <TableCell>{transectsText(drain.transectNames)}</TableCell>
              <TableCell>
                <StatusChip status={drain.checkStatus.status} />
              </TableCell>
              <TableCell>{lastCheckAgeText(drain.checkStatus.lastCheckedAt, now)}</TableCell>
              <TableCell>{drain.seasonCheckCount}</TableCell>
              <TableCell>{failedAttemptText(drain.checkStatus, now)}</TableCell>
            </TableRow>
          );
        })}
      </TableBody>
    </Table>
  );
}
