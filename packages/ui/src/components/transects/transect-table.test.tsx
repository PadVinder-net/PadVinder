import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, test, vi } from "vitest";
import { transectSummariesFixture } from "./fixtures";
import { TransectTable } from "./transect-table";

test("the table opens a transect on click and Enter, and greys an inactive one", async () => {
  const onOpen = vi.fn();
  const onHover = vi.fn();
  render(
    <TransectTable
      transects={transectSummariesFixture}
      hoveredId="transect-noord"
      onHover={onHover}
      onOpen={onOpen}
    />,
  );
  const noord = screen.getByRole("row", { name: /Rondje Noord/ });
  const station = screen.getByRole("row", { name: /Stationsroute/ });
  expect(noord.getAttribute("data-hovered")).toBe("true");
  expect(noord.className).not.toContain("text-muted-foreground");
  expect(station.className).toContain("text-muted-foreground");
  expect(screen.getByText("1,1 km")).toBeTruthy();
  expect(screen.getByText("650 m")).toBeTruthy();

  await userEvent.click(noord);
  expect(onOpen).toHaveBeenLastCalledWith("transect-noord");
  station.focus();
  await userEvent.keyboard("{Enter}");
  expect(onOpen).toHaveBeenLastCalledWith("transect-station");
  await userEvent.hover(station);
  expect(onHover).toHaveBeenLastCalledWith("transect-station");
});

test("the Puttenroute cell is empty for a regular transect", () => {
  render(
    <TransectTable
      transects={[transectSummariesFixture[2]!]}
      hoveredId={null}
      onHover={() => {}}
      onOpen={() => {}}
    />,
  );
  const cells = screen.getAllByRole("cell");
  expect(cells[1]!.textContent).toBe("");
});
