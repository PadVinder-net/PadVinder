import type { DrainCheckListItem } from "@padvinder/contracts";
import { checkPersonText, checkResultText } from "../../lib/drain-checks";
import { formatDateTime } from "../../lib/format";
import { Badge } from "../ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "../ui/table";

export type DrainChecksTableProps = {
  /** The season's checks loaded so far, newest first. */
  checks: DrainCheckListItem[];
  /** The season they belong to, for the text without checks. */
  season: number;
};

type Animal = DrainCheckListItem["animals"][number];

/** One line per animal, alive and dead together: "gewone pad: 2 levend, 1 dood". */
function animalLines(animals: Animal[]): string[] {
  const groups = new Map<string, { name: string; animals: Animal[] }>();
  for (const animal of animals) {
    const key = `${animal.kind}:${animal.speciesId ?? animal.name}`;
    const group = groups.get(key) ?? { name: animal.name, animals: [] };
    group.animals.push(animal);
    groups.set(key, group);
  }
  return [...groups.values()].map(
    (group) =>
      `${group.name}: ${checkResultText({ outcome: "animals", failureReason: null, animals: group.animals })}`,
  );
}

/** A drain's checks of one season, on the drain's page. */
export function DrainChecksTable({ checks, season }: DrainChecksTableProps) {
  if (checks.length === 0) return <p className="text-lg">Geen controles in seizoen {season}.</p>;
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>Wanneer</TableHead>
          <TableHead>Wie</TableHead>
          <TableHead>Uitkomst</TableHead>
          <TableHead>Dieren</TableHead>
          <TableHead>In ronde</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {checks.map((check) => (
          <TableRow key={check.id} className="align-top">
            <TableCell>{formatDateTime(check.observedAt)}</TableCell>
            <TableCell>{checkPersonText(check.person)}</TableCell>
            <TableCell className="whitespace-normal">
              <p>{checkResultText(check)}</p>
              {check.failureText !== null ? <p>{check.failureText}</p> : null}
              {check.note !== null ? <p className="text-muted-foreground">{check.note}</p> : null}
              {check.changed ? (
                <div className="mt-1">
                  {/* White on gray-600 has a contrast of about 7.5:1. */}
                  <Badge className="bg-gray-600 px-1.5 py-0 text-[0.6875rem] text-white">
                    gewijzigd
                  </Badge>
                </div>
              ) : null}
            </TableCell>
            <TableCell className="whitespace-normal">
              {animalLines(check.animals).map((line) => (
                <p key={line}>{line}</p>
              ))}
            </TableCell>
            <TableCell>{check.inRound ? "Ja" : ""}</TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}
