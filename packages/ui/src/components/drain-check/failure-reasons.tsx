import {
  FAILURE_TEXT_MAX_LENGTH,
  failureReasonSchema,
  type FailureReason,
} from "@padvinder/contracts";
import { failureReasonLabel } from "../../lib/drain-checks";
import { cn } from "../../lib/utils";
import { Input } from "../ui/input";
import { Label } from "../ui/label";

export type FailureReasonsProps = {
  reason: FailureReason | null;
  text: string;
  onChange(value: { reason: FailureReason; text: string }): void;
};

export function FailureReasons({ reason, text, onChange }: FailureReasonsProps) {
  return (
    <div className="flex flex-col gap-3 p-4">
      <h2 className="text-xl font-semibold">Waarom lukte het niet?</h2>
      <div role="radiogroup" aria-label="Waarom lukte het niet?" className="flex flex-col gap-3">
        {failureReasonSchema.options.map((option) => (
          <button
            key={option}
            type="button"
            role="radio"
            aria-checked={reason === option}
            onClick={() => onChange({ reason: option, text })}
            className={cn(
              "min-h-16 rounded-xl border-2 px-4 text-left text-lg font-medium",
              reason === option ? "border-foreground bg-muted" : "border-border bg-card",
            )}
          >
            {failureReasonLabel(option)}
          </button>
        ))}
      </div>
      {reason === "other" ? (
        <div className="flex flex-col gap-2">
          <Label htmlFor="failure-text" className="text-base">
            Wat ging er mis?
          </Label>
          <Input
            id="failure-text"
            required
            maxLength={FAILURE_TEXT_MAX_LENGTH}
            value={text}
            onChange={(event) => onChange({ reason: "other", text: event.target.value })}
            className="h-12 text-base"
          />
        </div>
      ) : null}
    </div>
  );
}
