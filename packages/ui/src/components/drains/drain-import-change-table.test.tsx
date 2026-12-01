import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, test, vi } from "vitest";
import { DrainImportChangeTable } from "./drain-import-change-table";
import { drainImportRowsFixture } from "./fixtures";

test("the change table writes each change in words and reports hover", async () => {
  const onHover = vi.fn();
  render(
    <DrainImportChangeTable
      rows={drainImportRowsFixture}
      hoveredId="import-new-2"
      onHover={onHover}
    />,
  );
  for (const header of ["Putnummer", "Straat", "Verandering"]) {
    expect(screen.getByRole("columnheader", { name: header })).toBeVisible();
  }
  expect(screen.getByText("Esdoornlaan, bij 14")).toBeVisible();
  expect(screen.getByText("Nieuw")).toBeVisible();
  expect(screen.getByText("Nieuw · ver van een straat")).toBeVisible();
  expect(
    screen.getByText("Type gewijzigd van kolk 300x500 naar kolk rond · 4 m verplaatst"),
  ).toBeVisible();
  expect(screen.getByText("12 m verplaatst")).toBeVisible();
  expect(screen.getByText("Ongewijzigd")).toBeVisible();
  expect(screen.getByText("Niet meer in het bestand · blijft staan")).toBeVisible();
  expect(screen.getByRole("row", { name: /import-new-2/ }).getAttribute("data-hovered")).toBe(
    "true",
  );
  const first = screen.getByRole("row", { name: /import-new-1/ });
  await userEvent.hover(first);
  expect(onHover).toHaveBeenLastCalledWith("import-new-1");
  await userEvent.unhover(first);
  expect(onHover).toHaveBeenLastCalledWith(null);
});
