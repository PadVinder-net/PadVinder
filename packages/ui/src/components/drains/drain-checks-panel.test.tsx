import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, test, vi } from "vitest";
import { DrainChecksPanel } from "./drain-checks-panel";
import { drainChecksFixture } from "./fixtures";

const cellTexts = (row: HTMLElement) =>
  within(row)
    .getAllByRole("cell")
    .map((cell) => cell.textContent);

test("the panel lists the checks newest first, with who, the outcome and the animals", () => {
  render(
    <DrainChecksPanel
      municipalId="VBS-001"
      checks={drainChecksFixture}
      error={null}
      onRetry={() => {}}
      onClose={() => {}}
    />,
  );
  expect(screen.getByRole("heading", { name: "Controles dit seizoen" })).toBeTruthy();
  expect(screen.getByText("VBS-001")).toBeTruthy();
  expect(screen.getAllByRole("columnheader").map((header) => header.textContent)).toEqual([
    "Wanneer",
    "Wie",
    "Uitkomst",
    "Dieren",
  ]);
  const rows = screen.getAllByRole("row").slice(1);
  expect(rows).toHaveLength(4);
  expect(cellTexts(rows[0]!)).toEqual([
    "14-03-2027, 20:42:00",
    "Sanne Bakker",
    "2 levend, 3 doodRooster zat los, weer goed teruggelegd.gewijzigd",
    "gewone pad: 2 levend, 1 doodonbekend: 1 doodmuis: 1 dood",
  ]);
  expect(cellTexts(rows[1]!)).toEqual(["11-03-2027, 20:15:00", "Een lid van Zuid", "Leeg", ""]);
  expect(cellTexts(rows[2]!)).toEqual([
    "08-03-2027, 21:05:00",
    "Daan Smit",
    "Niet gelukt: andersWegwerkzaamheden",
    "",
  ]);
  expect(cellTexts(rows[3]!)[2]).toBe("Niet gelukt: auto op de put");
  const outcome = within(rows[0]!).getAllByRole("cell")[2]!;
  expect(outcome.lastElementChild?.textContent).toBe("gewijzigd");
  expect(screen.getAllByText("gewijzigd")).toHaveLength(1);
});

test("the panel says when the drain has no checks this season", () => {
  render(
    <DrainChecksPanel
      municipalId="VBS-001"
      checks={[]}
      error={null}
      onRetry={() => {}}
      onClose={() => {}}
    />,
  );
  expect(screen.getByText("Nog geen controles dit seizoen.")).toBeTruthy();
  expect(screen.queryByRole("table")).toBeNull();
});

test("the panel offers a retry after a failed load, and closes", async () => {
  const onRetry = vi.fn();
  const onClose = vi.fn();
  render(
    <DrainChecksPanel
      municipalId="VBS-001"
      checks={undefined}
      error={new Error("offline")}
      onRetry={onRetry}
      onClose={onClose}
    />,
  );
  expect(screen.getByRole("alert")).toBeTruthy();
  await userEvent.click(screen.getByRole("button", { name: "Probeer opnieuw" }));
  expect(onRetry).toHaveBeenCalledOnce();
  await userEvent.click(screen.getByRole("button", { name: "Sluit" }));
  expect(onClose).toHaveBeenCalledOnce();
});

test("the panel shows that the checks are loading", () => {
  render(
    <DrainChecksPanel
      municipalId="VBS-001"
      checks={undefined}
      error={null}
      onRetry={() => {}}
      onClose={() => {}}
    />,
  );
  expect(screen.getByText("Controles laden…")).toBeTruthy();
});

test.each([
  [404, "not_found", "Dit bestaat niet meer."],
  [403, "not_allowed", "Dit mag je niet doen."],
])("the panel gives a %i error its own text and no retry", (statusCode, code, text) => {
  render(
    <DrainChecksPanel
      municipalId="VBS-001"
      checks={undefined}
      error={{ statusCode, error: "Error", message: "x", code }}
      onRetry={() => {}}
      onClose={() => {}}
    />,
  );
  expect(screen.getByRole("alert").textContent).toBe(text);
  expect(screen.queryByRole("button", { name: "Probeer opnieuw" })).toBeNull();
});

test("the panel offers a retry after a server error", () => {
  render(
    <DrainChecksPanel
      municipalId="VBS-001"
      checks={undefined}
      error={{ statusCode: 500, error: "Error", message: "x", code: "internal_error" }}
      onRetry={() => {}}
      onClose={() => {}}
    />,
  );
  expect(screen.getByRole("button", { name: "Probeer opnieuw" })).toBeTruthy();
});
