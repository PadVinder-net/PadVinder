import type { SAFETY_TEST, SafetyTestQuestion as Question } from "@padvinder/contracts";
import { useState } from "react";
import { Button } from "../ui/button";
import { SafetyTestFrame } from "./safety-test-frame";

export type SafetyTestQuestionProps = {
  question: Question;
  number: number;
  total: number;
  explanation: typeof SAFETY_TEST.explanation;
  onCorrect(answerId: string): void;
  onClose(): void;
};

export function SafetyTestQuestion({
  question,
  number,
  total,
  explanation,
  onCorrect,
  onClose,
}: SafetyTestQuestionProps) {
  const [wrong, setWrong] = useState(false);
  const step =
    question.aboutStep === 0 ? explanation.unsafe : explanation.steps[question.aboutStep - 1];
  return (
    <SafetyTestFrame
      title={`Vraag ${number} van ${total}`}
      onClose={onClose}
      footer={
        wrong && (
          <Button type="button" onClick={() => setWrong(false)} className="h-14 w-full text-lg">
            Probeer opnieuw
          </Button>
        )
      }
    >
      <p className="text-xl font-semibold">{question.text}</p>
      {wrong ? (
        <div role="alert" className="mt-4 flex flex-col gap-2 rounded-md bg-muted p-3 text-lg">
          <p className="font-semibold">
            {question.aboutStep === 0
              ? "Dat klopt niet. Lees dit nog eens:"
              : "Dat klopt niet. Lees deze stap nog eens:"}
          </p>
          <p>{step}</p>
        </div>
      ) : (
        <div className="mt-4 flex flex-col gap-3">
          {question.answers.map((answer) => (
            <Button
              key={answer.id}
              type="button"
              variant="outline"
              onClick={() =>
                answer.id === question.correctAnswerId ? onCorrect(answer.id) : setWrong(true)
              }
              className="h-auto min-h-14 justify-start px-4 py-3 text-left text-lg whitespace-normal"
            >
              {answer.text}
            </Button>
          ))}
        </div>
      )}
    </SafetyTestFrame>
  );
}
