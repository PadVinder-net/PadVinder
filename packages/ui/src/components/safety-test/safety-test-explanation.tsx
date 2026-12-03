import type { SAFETY_TEST } from "@padvinder/contracts";
import { Button } from "../ui/button";
import { SafetyTestFrame } from "./safety-test-frame";

export type SafetyTestExplanationProps = {
  explanation: typeof SAFETY_TEST.explanation;
  onNext(): void;
  onClose(): void;
};

export function SafetyTestExplanation({
  explanation,
  onNext,
  onClose,
}: SafetyTestExplanationProps) {
  return (
    <SafetyTestFrame
      title={explanation.title}
      onClose={onClose}
      footer={
        <Button type="button" onClick={onNext} className="h-14 w-full text-lg">
          Verder
        </Button>
      }
    >
      <ol className="flex list-decimal flex-col gap-3 pl-6 text-lg">
        {explanation.steps.map((step) => (
          <li key={step}>{step}</li>
        ))}
      </ol>
      <p className="mt-5 rounded-md bg-muted p-3 text-lg">{explanation.unsafe}</p>
    </SafetyTestFrame>
  );
}
