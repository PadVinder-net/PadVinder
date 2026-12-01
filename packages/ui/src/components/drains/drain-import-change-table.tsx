import type { DrainImportRow } from "@padvinder/contracts";
import { importChangeText, streetText } from "../../lib/drains";
import { cn } from "../../lib/utils";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "../ui/table";

export type DrainImportChangeTableProps = {
  rows: DrainImportRow[];
  hoveredId: string | null;
  onHover(id: string | null): void;
};

export function DrainImportChangeTable({ rows, hoveredId, onHover }: DrainImportChangeTableProps) {
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>Putnummer</TableHead>
          <TableHead>Straat</TableHead>
          <TableHead>Verandering</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {rows.map((row) => {
          const hovered = row.id === hoveredId;
          return (
            <TableRow
              key={row.id}
              data-hovered={hovered ? "true" : undefined}
              onMouseEnter={() => onHover(row.id)}
              onMouseLeave={() => onHover(null)}
              className={cn(hovered && "bg-accent")}
            >
              <TableCell className="font-medium">{row.municipalId}</TableCell>
              <TableCell>{streetText(row.street, row.houseNumber)}</TableCell>
              <TableCell>{importChangeText(row)}</TableCell>
            </TableRow>
          );
        })}
      </TableBody>
    </Table>
  );
}
