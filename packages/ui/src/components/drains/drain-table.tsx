import { streetText, transectsText } from "../../lib/drains";
import { cn } from "../../lib/utils";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "../ui/table";

export type DrainTableProps = {
  drains: {
    id: string;
    municipalId: string;
    street: string | null;
    houseNumber: string | null;
    transectNames: string[];
  }[];
  hoveredId: string | null;
  selectedId: string | null;
  onHover(id: string | null): void;
  onSelect(id: string): void;
};

export function DrainTable({ drains, hoveredId, selectedId, onHover, onSelect }: DrainTableProps) {
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>Putnummer</TableHead>
          <TableHead>Straat</TableHead>
          <TableHead>Trajecten</TableHead>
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
            </TableRow>
          );
        })}
      </TableBody>
    </Table>
  );
}
