import { useMe, usePassSafetyTest } from "@padvinder/api-client";
import { SAFETY_TEST } from "@padvinder/contracts";
import {
  captureHandledError,
  connectionMessage,
  SafetyTestDeclaration,
  SafetyTestExplanation,
  SafetyTestQuestion,
} from "@padvinder/ui";
import { useEffect, useRef, useState } from "react";
import { useFieldQueue } from "../lib/field-queue/field-queue-provider";
import { clearanceCopy } from "../lib/field-queue/sent-copies";
import { useConnection } from "../hooks/use-connection";
import { isNetworkFailure } from "../lib/network-failure";
import { newId } from "../lib/new-id";

const offlineMessage = "Je bent offline. Probeer het opnieuw als je weer verbinding hebt.";

type Step = "explanation" | number | "declaration";

type Answer = { questionId: string; answerId: string };

/**
 * The safety test: the explanation, the questions one by one, the declaration. Each answer is
 * graded here, so only "Ik ga akkoord" needs a connection; passing is sent directly, never queued
 * (the maintainer, 3 December 2026). Mount it to start at the explanation; unmounting keeps nothing.
 */
export function SafetyTestFlow({ onPassed, onClose }: { onPassed(): void; onClose(): void }) {
  const [step, setStep] = useState<Step>("explanation");
  const [answers, setAnswers] = useState<Answer[]>([]);
  const [error, setError] = useState<string | null>(null);
  // Made at the first tap on Ik ga akkoord and sent unchanged on every retry, so a resend after a
  // lost answer stores one clearance.
  const clearance = useRef<{ id: string; passedAt: string } | null>(null);
  // Set before `sending` can disable the button, so a double tap sends once.
  const accepting = useRef(false);
  // Closed while the request was on its way: the clearance is stored, but nothing runs.
  const open = useRef(true);
  useEffect(() => {
    open.current = true;
    return () => {
      open.current = false;
    };
  }, []);
  const { keep } = useFieldQueue();
  const accountId = useMe().data?.user.id;
  // The kept log is for a replay after a restore: a failure to write it never blocks the pass.
  const pass = usePassSafetyTest({
    onSent({ body, answeredAt }) {
      if (accountId === undefined) return;
      keep(clearanceCopy(accountId, body, body.passedAt, answeredAt)).catch(captureHandledError);
    },
  });
  const { reportNetwork } = useConnection();
  const { questions } = SAFETY_TEST;

  async function accept() {
    if (accepting.current) return;
    clearance.current ??= { id: newId(), passedAt: new Date().toISOString() };
    setError(null);
    if (!navigator.onLine) {
      setError(offlineMessage);
      return;
    }
    accepting.current = true;
    try {
      // Resolves after me is refetched, so `onPassed` sees the clearance.
      await pass.mutateAsync({
        ...clearance.current,
        testVersion: SAFETY_TEST.version,
        answers,
      });
    } catch (failure) {
      const network = isNetworkFailure(failure);
      reportNetwork(!network);
      if (open.current) setError(network ? offlineMessage : connectionMessage);
      return;
    } finally {
      accepting.current = false;
    }
    reportNetwork(true);
    if (open.current) onPassed();
  }

  if (step === "explanation") {
    return (
      <SafetyTestExplanation
        explanation={SAFETY_TEST.explanation}
        onNext={() => setStep(0)}
        onClose={onClose}
      />
    );
  }
  if (step === "declaration") {
    return (
      <SafetyTestDeclaration
        declaration={SAFETY_TEST.declaration}
        sending={pass.isPending}
        error={error}
        onAccept={() => void accept()}
        onClose={onClose}
      />
    );
  }
  const question = questions[step]!;
  return (
    <SafetyTestQuestion
      key={question.id}
      question={question}
      number={step + 1}
      total={questions.length}
      explanation={SAFETY_TEST.explanation}
      onCorrect={(answerId) => {
        setAnswers((current) => [
          ...current.filter((answer) => answer.questionId !== question.id),
          { questionId: question.id, answerId },
        ]);
        setStep(step + 1 < questions.length ? step + 1 : "declaration");
      }}
      onClose={onClose}
    />
  );
}
