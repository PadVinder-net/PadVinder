import { render, screen, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { expect, test, vi } from "vitest";
import { checkFixtureNow } from "../drain-check/fixtures";
import { MAP_LOCALE } from "../map/base-map";
import { DrainPopup, type DrainPopupProps } from "./drain-popup";
import { drainTableFixture } from "./fixtures";

// A MapLibre popup needs a map. The stand-in draws the close button as MapLibre does, named
// from the map's locale.
vi.mock("react-map-gl/maplibre", () => ({
  Popup: (props: { children: ReactNode; className?: string; closeButton?: boolean }) => (
    <div data-testid="popup" className={props.className}>
      {props.closeButton && <button type="button" aria-label={MAP_LOCALE["Popup.Close"]} />}
      {props.children}
    </div>
  ),
}));

function fixtureDrain(municipalId: string): DrainPopupProps["drain"] {
  const row = drainTableFixture.find((drain) => drain.municipalId === municipalId);
  if (!row) throw new Error(`No fixture drain ${municipalId}.`);
  return {
    municipalId,
    street: "Esdoornlaan",
    houseNumber: "14",
    type: "kolk rond",
    transectNames: ["Rondje Noord"],
    position: { longitude: 5.174208, latitude: 52.031139 },
    checkStatus: row.checkStatus,
  };
}

function rows(): [string, string][] {
  const list = document.querySelector("dl");
  if (!list) throw new Error("The popup has no list of details.");
  return within(list as HTMLElement)
    .getAllByRole("term")
    .map((term) => [term.textContent ?? "", term.nextElementSibling?.textContent ?? ""]);
}

test("the header shows the number with the address beside it", () => {
  render(<DrainPopup drain={fixtureDrain("VBS-001")} now={checkFixtureNow} onClose={() => {}} />);
  const header = screen.getByText("VBS-001").parentElement;
  expect(header?.textContent).toBe("VBS-001Esdoornlaan, bij 14");
});

test("the details are rows of a name and a value; Laatste poging only when it failed later", () => {
  render(<DrainPopup drain={fixtureDrain("VBS-001")} now={checkFixtureNow} onClose={() => {}} />);
  expect(rows()).toEqual([
    ["Type", "kolk rond"],
    ["Trajecten", "Rondje Noord"],
    ["Status", "Net gecontroleerd"],
    ["Laatste controle", "gisteren"],
  ]);
});

test("a newer failed attempt adds the row Laatste poging", () => {
  render(<DrainPopup drain={fixtureDrain("VBS-002")} now={checkFixtureNow} onClose={() => {}} />);
  expect(rows().at(-1)).toEqual(["Laatste poging", "Niet gelukt (rooster zit vast), gisteren"]);
});

test("the close button keeps its name and gets the popup's own style", () => {
  render(<DrainPopup drain={fixtureDrain("VBS-001")} now={checkFixtureNow} onClose={() => {}} />);
  expect(screen.getByRole("button", { name: "Sluit" })).toBeInTheDocument();
  expect(screen.getByTestId("popup")).toHaveClass("drain-popup");
});
