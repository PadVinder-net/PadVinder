import { SAFETY_TEST } from "@padvinder/contracts";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, test, vi } from "vitest";
import { SafetyTestDeclaration } from "./safety-test-declaration";

const { declaration } = SAFETY_TEST;

test("Ik ga akkoord stays disabled until all three are ticked", async () => {
  const onAccept = vi.fn();
  render(
    <SafetyTestDeclaration
      declaration={declaration}
      sending={false}
      error={null}
      onAccept={onAccept}
      onClose={() => {}}
    />,
  );
  const accept = screen.getByRole("button", { name: "Ik ga akkoord" });
  const boxes = screen.getAllByRole("checkbox");
  expect(boxes).toHaveLength(3);
  expect(accept).toBeDisabled();
  await userEvent.click(boxes[0]!);
  await userEvent.click(boxes[1]!);
  expect(accept).toBeDisabled();
  await userEvent.click(boxes[2]!);
  expect(accept).toBeEnabled();
  await userEvent.click(accept);
  expect(onAccept).toHaveBeenCalledOnce();
});

test("shows the error and the insurance link in a new tab", () => {
  render(
    <SafetyTestDeclaration
      declaration={declaration}
      sending={false}
      error="Je bent offline. Probeer het opnieuw als je weer verbinding hebt."
      onAccept={() => {}}
      onClose={() => {}}
    />,
  );
  expect(screen.getByText(/Je bent offline/)).toBeVisible();
  const link = screen.getByRole("link");
  expect(link).toHaveAttribute("href", declaration.insurance.moreInformationUrl);
  expect(link).toHaveAttribute("target", "_blank");
});
