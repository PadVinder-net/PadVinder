import type { TransectSummary } from "@padvinder/contracts";
import { formatLength } from "../../lib/format";
import { cn } from "../../lib/utils";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "../ui/table";

export type TransectTableProps = {
  transects: TransectSummary[];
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

export function TransectTable({ transects, hoveredId, onHover, onOpen }: TransectTableProps) {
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
            </TableRow>
          );
        })}
      </TableBody>
    </Table>
  );
}
