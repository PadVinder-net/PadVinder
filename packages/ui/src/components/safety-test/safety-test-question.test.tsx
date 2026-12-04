import { SAFETY_TEST } from "@padvinder/contracts";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, test, vi } from "vitest";
import { SafetyTestQuestion } from "./safety-test-question";

const { explanation, questions } = SAFETY_TEST;
const traffic = questions[1]!;
const car = questions[2]!;

test("a wrong answer shows its step and keeps the question", async () => {
  const onCorrect = vi.fn();
  render(
    <SafetyTestQuestion
      question={traffic}
      number={2}
      total={6}
      explanation={explanation}
      onCorrect={onCorrect}
      onClose={() => {}}
    />,
  );
  await userEvent.click(screen.getByRole("button", { name: "Ik tel alvast de dieren" }));
  expect(screen.getByText("Dat klopt niet. Lees deze stap nog eens:")).toBeVisible();
  expect(screen.getByText(explanation.steps[2]!)).toBeVisible();
  expect(onCorrect).not.toHaveBeenCalled();
  await userEvent.click(screen.getByRole("button", { name: "Probeer opnieuw" }));
  expect(screen.queryByText("Dat klopt niet. Lees deze stap nog eens:")).toBeNull();
  await userEvent.click(screen.getByRole("button", { name: "Ik let op het verkeer" }));
  expect(onCorrect).toHaveBeenCalledWith("watchTraffic");
});

test("aboutStep 0 shows the unsafe paragraph", async () => {
  render(
    <SafetyTestQuestion
      question={car}
      number={3}
      total={6}
      explanation={explanation}
      onCorrect={() => {}}
      onClose={() => {}}
    />,
  );
  await userEvent.click(screen.getByRole("button", { name: "Ik trek het rooster er toch uit" }));
  // The unsafe paragraph is not a step.
  expect(screen.getByText("Dat klopt niet. Lees dit nog eens:")).toBeVisible();
  expect(screen.queryByText("Dat klopt niet. Lees deze stap nog eens:")).toBeNull();
  expect(screen.getByText(explanation.unsafe)).toBeVisible();
});
