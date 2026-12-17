import { render, screen, within } from "@testing-library/react";
import { expect, test } from "vitest";
import { transectRoundsFixture } from "./fixtures";
import { TransectRoundsTable } from "./transect-rounds-table";

const cellTexts = (row: HTMLElement) =>
  within(row)
    .getAllByRole("cell")
    .map((cell) => cell.textContent);

test("the table lists the rounds newest first, with their end, who and the counts", () => {
  render(<TransectRoundsTable rounds={transectRoundsFixture} />);
  expect(screen.getAllByRole("columnheader").map((header) => header.textContent)).toEqual([
    "Gestart",
    "Gestopt",
    "Wie",
    "Putten gecontroleerd",
    "Niet gelukt",
  ]);
  const rows = screen.getAllByRole("row").slice(1);
  expect(rows.map(cellTexts)).toEqual([
    ["15-03-2027, 20:40:00", "Loopt nog", "Sanne Bakker", "3", "0"],
    ["14-03-2027, 20:30:00", "14-03-2027, 21:45:00", "Een lid van Zuid", "8", "1"],
    [
      "11-03-2027, 20:05:00",
      "11-03-2027, 20:50:00Gesloten door het systeem",
      "Daan Smit",
      "5",
      "2",
    ],
    ["08-03-2027, 21:00:00", "08-03-2027, 21:30:00", "Verwijderd account", "0", "0"],
  ]);
});

test("without rounds it says the route was not walked yet", () => {
  render(<TransectRoundsTable rounds={[]} />);
  expect(screen.getByText("Dit traject is nog niet gelopen.")).toBeInTheDocument();
  expect(screen.queryByRole("table")).toBeNull();
});
