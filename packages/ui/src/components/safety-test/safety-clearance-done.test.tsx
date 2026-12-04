import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, test, vi } from "vitest";
import { SafetyClearanceDone } from "./safety-clearance-done";

test("names the day and the end of the season", async () => {
  const onReadAgain = vi.fn();
  render(
    <SafetyClearanceDone
      passedAt="2026-12-03T10:00:00+01:00"
      season={2027}
      onReadAgain={onReadAgain}
    />,
  );
  expect(screen.getByText("Gedaan op 3 december 2026.")).toBeVisible();
  expect(screen.getByText("Geldig tot en met 31 oktober 2027.")).toBeVisible();
  await userEvent.click(screen.getByRole("button", { name: "Lees de uitleg opnieuw" }));
  expect(onReadAgain).toHaveBeenCalledOnce();
});
