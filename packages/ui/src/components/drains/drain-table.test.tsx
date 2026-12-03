import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, test, vi } from "vitest";
import { checkFixtureNow } from "../drain-check/fixtures";
import { DrainTable } from "./drain-table";
import { drainTableFixture } from "./fixtures";

test("the table reports hover and selection, and marks the selected row", async () => {
  const onHover = vi.fn();
  const onSelect = vi.fn();
  render(
    <DrainTable
      drains={drainTableFixture}
      hoveredId={drainTableFixture[1]!.id}
      selectedId={drainTableFixture[0]!.id}
      onHover={onHover}
      onSelect={onSelect}
    />,
  );
  const first = screen.getByRole("row", { name: /VBS-001/ });
  const second = screen.getByRole("row", { name: /VBS-002/ });
  expect(first.getAttribute("aria-selected")).toBe("true");
  expect(second.getAttribute("aria-selected")).not.toBe("true");
  expect(second.getAttribute("data-hovered")).toBe("true");
  expect(screen.getByText("Esdoornlaan, bij 14")).toBeTruthy();
  expect(screen.getAllByText("geen").length).toBeGreaterThan(0);

  await userEvent.hover(first);
  expect(onHover).toHaveBeenLastCalledWith(drainTableFixture[0]!.id);
  await userEvent.unhover(first);
  expect(onHover).toHaveBeenLastCalledWith(null);
  await userEvent.click(second);
  expect(onSelect).toHaveBeenLastCalledWith(drainTableFixture[1]!.id);
  second.focus();
  await userEvent.keyboard("{Enter}");
  expect(onSelect).toHaveBeenCalledTimes(2);
});

test.each([
  ["VBS-004", ["Aan de beurt", "Nog niet gecontroleerd", "0", ""]],
  ["VBS-001", ["Net gecontroleerd", "Laatste controle gisteren", "4", ""]],
  [
    "VBS-002",
    [
      "Kan weer",
      "Laatste controle 4 dagen geleden",
      "2",
      "Niet gelukt (rooster zit vast), gisteren",
    ],
  ],
  [
    "VBS-003",
    [
      "Aan de beurt",
      "Laatste controle 14 dagen geleden",
      "1",
      "Niet gelukt (auto op de put), gisteren",
    ],
  ],
])(
  "the row of %s shows its status, last check, season count and failed attempt",
  (municipalId, cells) => {
    render(
      <DrainTable
        drains={drainTableFixture}
        now={checkFixtureNow}
        hoveredId={null}
        selectedId={null}
        onHover={() => {}}
        onSelect={() => {}}
      />,
    );
    const headers = screen.getAllByRole("columnheader").map((header) => header.textContent);
    expect(headers.slice(3)).toEqual([
      "Status",
      "Laatste controle",
      "Controles dit seizoen",
      "Laatste poging",
    ]);
    const row = screen.getByRole("row", { name: new RegExp(municipalId) });
    const texts = within(row)
      .getAllByRole("cell")
      .map((cell) => cell.textContent);
    expect(texts.slice(3)).toEqual(cells);
  },
);
