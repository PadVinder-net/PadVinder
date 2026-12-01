import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, test, vi } from "vitest";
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
