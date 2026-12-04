import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, test, vi } from "vitest";
import { SafetyTestActionSheet } from "./safety-test-action-sheet";

test("offers to start the test or wait", async () => {
  const onStart = vi.fn();
  const onLater = vi.fn();
  render(<SafetyTestActionSheet onStart={onStart} onLater={onLater} />);
  expect(screen.getByText(/Doe eerst de veiligheidstoets/)).toBeVisible();
  await userEvent.click(screen.getByRole("button", { name: "Start de toets" }));
  expect(onStart).toHaveBeenCalledOnce();
  await userEvent.click(screen.getByRole("button", { name: "Niet nu" }));
  expect(onLater).toHaveBeenCalledOnce();
});
