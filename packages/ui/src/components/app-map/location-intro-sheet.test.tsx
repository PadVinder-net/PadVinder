import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, test, vi } from "vitest";
import { LocationIntroSheet } from "./location-intro-sheet";

test("the intro sheet's buttons call accept and decline", async () => {
  const accept = vi.fn();
  const decline = vi.fn();
  render(<LocationIntroSheet onAccept={accept} onDecline={decline} />);
  expect(
    screen.getByText(
      "PadVinder laat zien waar je staat. Je locatie wordt alleen bewaard bij een putcontrole.",
    ),
  ).toBeVisible();
  await userEvent.click(screen.getByRole("button", { name: "Toon mijn locatie" }));
  expect(accept).toHaveBeenCalledOnce();
  await userEvent.click(screen.getByRole("button", { name: "Niet nu" }));
  expect(decline).toHaveBeenCalledOnce();
});
