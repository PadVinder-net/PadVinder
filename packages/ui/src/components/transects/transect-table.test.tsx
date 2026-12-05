import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, test, vi } from "vitest";
import { checkFixtureNow } from "../drain-check/fixtures";
import { transectSummariesFixture } from "./fixtures";
import { RouteStatusSummary, TransectTable } from "./transect-table";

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

function renderTable() {
  render(
    <TransectTable
      transects={transectSummariesFixture}
      now={checkFixtureNow}
      hoveredId={null}
      onHover={() => {}}
      onOpen={() => {}}
    />,
  );
}

function cellIn(rowName: string, header: string): HTMLElement {
  const headers = screen.getAllByRole("columnheader").map((cell) => cell.textContent);
  const column = headers.indexOf(header);
  expect(column).toBeGreaterThan(0);
  const row = screen.getByRole("row", { name: new RegExp(rowName) });
  return within(row).getAllByRole("cell")[column]!;
}

/** The text a sighted user sees: without the hidden description of the chip. */
function visibleText(element: HTMLElement): string {
  const copy = element.cloneNode(true) as HTMLElement;
  for (const hidden of copy.querySelectorAll("[hidden]")) hidden.remove();
  return copy.textContent ?? "";
}

const zuidWalkers =
  "Wordt nu gelopen door een lid van Zuid, sinds 15-03-2027, 20:45:00" +
  "Wordt nu gelopen door Sanne Bakker, sinds 15-03-2027, 21:05:00";

test.each([
  ["Rondje Noord", "Net gecontroleerd", "gisteren"],
  ["Stationsroute", "Kan weer", "4 dagen geleden"],
  ["Beukenroute", "Aan de beurt", "Nog niet"],
  ["Zuidroute", "Wordt nu gelopen", ""],
  ["Wandelpad langs de vaart", "", ""],
])("the Status and Laatste controle cells of %s", (name, status, lastCheck) => {
  renderTable();
  const headers = screen.getAllByRole("columnheader").map((cell) => cell.textContent);
  expect(headers.indexOf("Laatste controle")).toBe(headers.indexOf("Status") + 1);
  expect(visibleText(cellIn(name, "Status"))).toBe(status);
  expect(cellIn(name, "Laatste controle").textContent).toBe(lastCheck);
});

test("the chip of a walked route shows who walks it in a tooltip, on hover and on focus", async () => {
  renderTable();
  const chip = within(cellIn("Zuidroute", "Status")).getByText("Wordt nu gelopen");
  const description = document.getElementById(chip.getAttribute("aria-describedby") ?? "");
  expect(description?.textContent).toBe(
    "Wordt nu gelopen door een lid van Zuid, sinds 15-03-2027, 20:45:00. " +
      "Wordt nu gelopen door Sanne Bakker, sinds 15-03-2027, 21:05:00",
  );
  expect(screen.queryByRole("tooltip")).toBeNull();

  await userEvent.hover(chip);
  expect((await screen.findByRole("tooltip")).textContent).toBe(zuidWalkers);
  // Radix closes a hovered tooltip on pointer moves outside it, which jsdom does not make.
  await userEvent.unhover(chip);
  await userEvent.keyboard("{Escape}");
  await waitFor(() => expect(screen.queryByRole("tooltip")).toBeNull());

  screen.getByRole("row", { name: /Zuidroute/ }).focus();
  await userEvent.tab();
  expect(document.activeElement).toBe(chip);
  expect((await screen.findByRole("tooltip")).textContent).toBe(zuidWalkers);
});

test("a chip without walkers has no tooltip and is not focusable", () => {
  renderTable();
  const chip = within(cellIn("Beukenroute", "Status")).getByText("Aan de beurt");
  expect(chip.hasAttribute("tabindex")).toBe(false);
  expect(chip.hasAttribute("aria-describedby")).toBe(false);
});

test.each([
  ["Zuidroute", "Wordt nu gelopen" + zuidWalkers],
  ["Stationsroute", "Kan weerLaatste controle 4 dagen geleden"],
])("RouteStatusSummary of %s shows who walks it, else the last check", (name, text) => {
  const transect = transectSummariesFixture.find((summary) => summary.name === name)!;
  const { container } = render(<RouteStatusSummary transect={transect} now={checkFixtureNow} />);
  expect(container.textContent).toBe(text);
});
