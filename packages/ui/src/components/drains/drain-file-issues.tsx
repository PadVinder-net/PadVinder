import { MAX_DRAIN_FILE_ISSUES } from "@padvinder/contracts";
import { drainFileIssueMessage } from "../../lib/messages";

export type DrainFileIssuesProps = {
  issues: { path: string; code?: string }[];
};

/** Why the server refused a drain file: one line per issue. */
export function DrainFileIssues({ issues }: DrainFileIssuesProps) {
  return (
    <div role="alert" className="flex flex-col gap-2 text-base text-destructive">
      <p className="font-medium">
        Dit bestand is niet geïmporteerd. Pas het aan en probeer het opnieuw.
      </p>
      <ul className="list-disc space-y-1 pl-6">
        {issues.map((issue, index) => (
          <li key={`${issue.path}-${index}`}>{drainFileIssueMessage(issue)}</li>
        ))}
      </ul>
      {issues.length === MAX_DRAIN_FILE_ISSUES ? <p>Dit zijn de eerste 200 fouten.</p> : null}
    </div>
  );
}
