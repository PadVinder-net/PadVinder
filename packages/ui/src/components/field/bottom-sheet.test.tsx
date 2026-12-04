import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, test, vi } from "vitest";
import { BottomSheet } from "./bottom-sheet";

test("shows its title and content, and closes with Sluit and Escape", async () => {
  const onClose = vi.fn();
  render(
    <BottomSheet title="Niet bewaard" onClose={onClose}>
      <p>inhoud</p>
    </BottomSheet>,
  );
  expect(screen.getByRole("dialog", { name: "Niet bewaard" })).toBeVisible();
  expect(screen.getByText("inhoud")).toBeVisible();
  await userEvent.click(screen.getByRole("button", { name: "Sluit" }));
  expect(onClose).toHaveBeenCalledOnce();
  await userEvent.keyboard("{Escape}");
  expect(onClose).toHaveBeenCalledTimes(2);
});
