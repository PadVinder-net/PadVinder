import { render, screen } from "@testing-library/react";
import { expect, test } from "vitest";
import { DrainImportProgress } from "./drain-import-progress";

function states(): string[] {
  return screen
    .getAllByRole("listitem")
    .map((item) => item.querySelector("[aria-label]")?.getAttribute("aria-label") ?? "");
}

test("the progress marks each step", () => {
  const { rerender } = render(<DrainImportProgress stage="fetching_streets" failed={false} />);
  expect(screen.getByText("Bestand gelezen")).toBeVisible();
  expect(screen.getByText("Straten en paden in de buurt ophalen")).toBeVisible();
  expect(screen.getByText("Overzicht maken")).toBeVisible();
  expect(states()).toEqual(["klaar", "bezig", "wacht"]);
  rerender(<DrainImportProgress stage="building_overview" failed={false} />);
  expect(states()).toEqual(["klaar", "klaar", "bezig"]);
  rerender(<DrainImportProgress stage="fetching_streets" failed />);
  expect(states()).toEqual(["klaar", "mislukt", "wacht"]);
  rerender(<DrainImportProgress stage={null} failed={false} />);
  expect(states()).toEqual(["klaar", "bezig", "wacht"]);
});
