import { render, screen, within } from "@testing-library/react";
import { expect, test } from "vitest";
import { DrainChecksTable } from "./drain-checks-table";
import { drainChecksFixture } from "./fixtures";

const cellTexts = (row: HTMLElement) =>
  within(row)
    .getAllByRole("cell")
    .map((cell) => cell.textContent);

test("the table lists the checks newest first, with who, the outcome, the animals and the round", () => {
  render(<DrainChecksTable checks={drainChecksFixture} season={2027} />);
  expect(screen.getAllByRole("columnheader").map((header) => header.textContent)).toEqual([
    "Wanneer",
    "Wie",
    "Uitkomst",
    "Dieren",
    "In ronde",
  ]);
  const rows = screen.getAllByRole("row").slice(1);
  expect(rows).toHaveLength(4);
  expect(cellTexts(rows[0]!)).toEqual([
    "14-03-2027, 20:42:00",
    "Sanne Bakker",
    "2 levend, 3 doodRooster zat los, weer goed teruggelegd.gewijzigd",
    "gewone pad: 2 levend, 1 doodonbekend: 1 doodmuis: 1 dood",
    "Ja",
  ]);
  expect(cellTexts(rows[1]!)).toEqual([
    "11-03-2027, 20:15:00",
    "Een lid van Zuid",
    "Leeg",
    "",
    "Ja",
  ]);
  expect(cellTexts(rows[2]!)).toEqual([
    "08-03-2027, 21:05:00",
    "Daan Smit",
    "Niet gelukt: andersWegwerkzaamheden",
    "",
    "",
  ]);
  expect(cellTexts(rows[3]!)[2]).toBe("Niet gelukt: auto op de put");
  const outcome = within(rows[0]!).getAllByRole("cell")[2]!;
  expect(outcome.lastElementChild?.textContent).toBe("gewijzigd");
  expect(screen.getAllByText("gewijzigd")).toHaveLength(1);
});

test("without checks the table names the season", () => {
  render(<DrainChecksTable checks={[]} season={2026} />);
  expect(screen.getByText("Geen controles in seizoen 2026.")).toBeInTheDocument();
  expect(screen.queryByRole("table")).toBeNull();
});
