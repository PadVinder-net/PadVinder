import type { DrainImportStage } from "@padvinder/contracts";
import { cn } from "../../lib/utils";

type StepState = "done" | "active" | "waiting" | "failed";

const stateLabels: Record<StepState, string> = {
  done: "klaar",
  active: "bezig",
  waiting: "wacht",
  failed: "mislukt",
};

export type DrainImportProgressProps = {
  stage: DrainImportStage | null;
  failed: boolean;
};

function stepStates(stage: DrainImportStage | null, failed: boolean): StepState[] {
  if (failed) return ["done", "failed", "waiting"];
  if (stage === "building_overview") return ["done", "done", "active"];
  return ["done", "active", "waiting"];
}

const steps = ["Bestand gelezen", "Straten en paden in de buurt ophalen", "Overzicht maken"];

function StepIcon({ state }: { state: StepState }) {
  return (
    <svg
      role="img"
      aria-label={stateLabels[state]}
      viewBox="0 0 24 24"
      className={cn(
        "size-6 shrink-0",
        state === "done" && "text-primary",
        state === "active" && "animate-pulse text-primary",
        state === "waiting" && "text-muted-foreground",
        state === "failed" && "text-destructive",
      )}
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {state === "done" ? (
        <>
          <circle cx="12" cy="12" r="10" />
          <path d="m8 12 3 3 5-6" />
        </>
      ) : state === "failed" ? (
        <>
          <circle cx="12" cy="12" r="10" />
          <path d="m9 9 6 6M15 9l-6 6" />
        </>
      ) : state === "active" ? (
        <>
          <circle cx="12" cy="12" r="10" />
          <circle cx="12" cy="12" r="4" fill="currentColor" />
        </>
      ) : (
        <circle cx="12" cy="12" r="10" strokeDasharray="3 3" />
      )}
    </svg>
  );
}

/** The three steps of preparing an import, with their state as an icon. */
export function DrainImportProgress({ stage, failed }: DrainImportProgressProps) {
  const states = stepStates(stage, failed);
  return (
    <ol className="flex flex-col gap-3 text-base">
      {steps.map((step, index) => (
        <li key={step} className="flex items-center gap-3">
          <StepIcon state={states[index]!} />
          <span className={cn(states[index] === "waiting" && "text-muted-foreground")}>{step}</span>
        </li>
      ))}
    </ol>
  );
}
