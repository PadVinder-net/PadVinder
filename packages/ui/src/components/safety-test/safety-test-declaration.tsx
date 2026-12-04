import type { SAFETY_TEST } from "@padvinder/contracts";
import { useState } from "react";
import { Button } from "../ui/button";
import { Checkbox } from "../ui/checkbox";
import { SafetyTestFrame } from "./safety-test-frame";

export type SafetyTestDeclarationProps = {
  declaration: typeof SAFETY_TEST.declaration;
  sending: boolean;
  /** Dutch text shown above the button, such as the offline message. */
  error: string | null;
  onAccept(): void;
  onClose(): void;
};

export function SafetyTestDeclaration({
  declaration,
  sending,
  error,
  onAccept,
  onClose,
}: SafetyTestDeclarationProps) {
  const [ticked, setTicked] = useState<boolean[]>(declaration.statements.map(() => false));
  const { insurance } = declaration;
  return (
    <SafetyTestFrame
      title="Verklaring"
      onClose={onClose}
      footer={
        <div className="flex flex-col gap-3">
          {error && (
            <p role="alert" className="text-base font-medium text-destructive">
              {error}
            </p>
          )}
          <Button
            type="button"
            disabled={sending || !ticked.every(Boolean)}
            onClick={onAccept}
            className="h-14 w-full text-lg"
          >
            Ik ga akkoord
          </Button>
        </div>
      }
    >
      <div className="flex flex-col gap-2">
        {declaration.statements.map((statement, index) => {
          const id = `declaration-${index}`;
          return (
            <div key={statement} className="flex items-start gap-3">
              <Checkbox
                id={id}
                checked={ticked[index]}
                onCheckedChange={(next) =>
                  setTicked((current) =>
                    current.map((value, i) => (i === index ? next === true : value)),
                  )
                }
                className="mt-0.5 size-7 rounded-md"
              />
              <label htmlFor={id} className="flex-1 py-1 text-lg">
                {statement}
              </label>
            </div>
          );
        })}
      </div>
      <h2 className="mt-6 text-xl font-semibold">{insurance.title}</h2>
      <div className="mt-2 flex flex-col gap-3 text-lg">
        {insurance.paragraphs.map((paragraph) => (
          <p key={paragraph}>{paragraph}</p>
        ))}
        <ol className="flex list-decimal flex-col gap-2 pl-6">
          {insurance.steps.map((step) => (
            <li key={step}>{step}</li>
          ))}
        </ol>
        <a
          href={insurance.moreInformationUrl}
          target="_blank"
          rel="noreferrer"
          className="inline-flex min-h-11 items-center font-medium text-primary underline"
        >
          Meer informatie over de verzekering
        </a>
      </div>
    </SafetyTestFrame>
  );
}
