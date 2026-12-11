import type { TransectRoundListItem } from "@padvinder/contracts";
import { checkPersonText } from "../../lib/drain-checks";
import { formatDateTime } from "../../lib/format";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "../ui/table";

export type TransectRoundsTableProps = {
  /** The rounds loaded so far, newest first. */
  rounds: TransectRoundListItem[];
};

/** A route's rounds, running ones included, on the transect's page. */
export function TransectRoundsTable({ rounds }: TransectRoundsTableProps) {
  if (rounds.length === 0) return <p className="text-lg">Dit traject is nog niet gelopen.</p>;
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>Gestart</TableHead>
          <TableHead>Gestopt</TableHead>
          <TableHead>Wie</TableHead>
          <TableHead className="text-right">Putten gecontroleerd</TableHead>
          <TableHead className="text-right">Niet gelukt</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {rounds.map((round) => (
          <TableRow key={round.id} className="align-top">
            <TableCell>{formatDateTime(round.startedAt)}</TableCell>
            <TableCell>
              <p>{round.endedAt === null ? "Loopt nog" : formatDateTime(round.endedAt)}</p>
              {round.endedBy === "system" ? (
                <p className="text-muted-foreground">Gesloten door het systeem</p>
              ) : null}
            </TableCell>
            <TableCell>{checkPersonText(round.person)}</TableCell>
            <TableCell className="text-right tabular-nums">{round.drainCount}</TableCell>
            <TableCell className="text-right tabular-nums">{round.failedCount}</TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}
