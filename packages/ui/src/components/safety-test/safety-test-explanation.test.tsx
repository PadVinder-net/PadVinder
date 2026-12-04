import { SAFETY_TEST } from "@padvinder/contracts";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, test, vi } from "vitest";
import { SafetyTestExplanation } from "./safety-test-explanation";

test("lists the steps and the unsafe paragraph, and goes on with Verder", async () => {
  const onNext = vi.fn();
  render(
    <SafetyTestExplanation
      explanation={SAFETY_TEST.explanation}
      onNext={onNext}
      onClose={() => {}}
    />,
  );
  expect(screen.getAllByRole("listitem")).toHaveLength(SAFETY_TEST.explanation.steps.length);
  expect(screen.getByText(SAFETY_TEST.explanation.unsafe)).toBeVisible();
  expect(screen.getByText("Voorlopige tekst")).toBeVisible();
  await userEvent.click(screen.getByRole("button", { name: "Verder" }));
  expect(onNext).toHaveBeenCalledOnce();
});

test("is a modal dialog that takes the focus", () => {
  render(
    <SafetyTestExplanation
      explanation={SAFETY_TEST.explanation}
      onNext={() => {}}
      onClose={() => {}}
    />,
  );
  const dialog = screen.getByRole("dialog", { name: SAFETY_TEST.explanation.title });
  expect(dialog).toHaveAttribute("aria-modal", "true");
  expect(dialog).toHaveFocus();
});
