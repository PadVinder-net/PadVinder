import { apiErrorSchema, type DrainCheckListItem } from "@padvinder/contracts";
import { useId } from "react";
import { checkPersonText, checkResultText } from "../../lib/drain-checks";
import { formatDateTime } from "../../lib/format";
import { apiErrorMessage } from "../../lib/messages";
import { Badge } from "../ui/badge";
import { Button } from "../ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "../ui/table";

export type DrainChecksPanelProps = {
  municipalId: string;
  /** This season's checks, newest first; undefined while they load. */
  checks: DrainCheckListItem[] | undefined;
  /** The failed load, if any; null otherwise. */
  error: unknown;
  onRetry(): void;
  onClose(): void;
};

/** A retry can only fix an error without an answer (network) or a server error. */
function failure(error: unknown): { message: string; canRetry: boolean } {
  const parsed = apiErrorSchema.safeParse(error);
  if (!parsed.success) return { message: apiErrorMessage(null), canRetry: true };
  return {
    message: apiErrorMessage(parsed.data.code),
    canRetry: parsed.data.statusCode >= 500,
  };
}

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

function ChecksTable({ checks }: { checks: DrainCheckListItem[] }) {
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>Wanneer</TableHead>
          <TableHead>Wie</TableHead>
          <TableHead>Uitkomst</TableHead>
          <TableHead>Dieren</TableHead>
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
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}

/** A drain's checks of this season, beside the drain table while the drain is selected. */
export function DrainChecksPanel({
  municipalId,
  checks,
  error,
  onRetry,
  onClose,
}: DrainChecksPanelProps) {
  const headingId = useId();
  return (
    <section
      aria-labelledby={headingId}
      className="flex w-full flex-col gap-3 rounded-lg border p-4"
    >
      <div className="flex items-start justify-between gap-4">
        <div>
          <h2 id={headingId} className="text-xl font-bold">
            Controles dit seizoen
          </h2>
          <p className="text-muted-foreground">{municipalId}</p>
        </div>
        <Button size="lg" variant="outline" onClick={onClose}>
          Sluit
        </Button>
      </div>
      {checks === undefined && error ? (
        <div className="flex flex-col items-start gap-4 text-lg">
          <p role="alert">{failure(error).message}</p>
          {failure(error).canRetry ? (
            <Button size="lg" onClick={onRetry}>
              Probeer opnieuw
            </Button>
          ) : null}
        </div>
      ) : checks === undefined ? (
        <p className="text-lg">Controles laden…</p>
      ) : checks.length === 0 ? (
        <p className="text-lg">Nog geen controles dit seizoen.</p>
      ) : (
        <ChecksTable checks={checks} />
      )}
    </section>
  );
}
