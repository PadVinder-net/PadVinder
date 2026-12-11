import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, test } from "vitest";
import { MapAttribution } from "./map-attribution";

const OPENFREEMAP =
  '<a href="https://openfreemap.org">OpenFreeMap</a> <a href="https://www.openmaptiles.org/">&copy; OpenMapTiles</a> Data from <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>';

test("shows the credit as plain text, without a link", () => {
  const { container } = render(<MapAttribution attributions={[OPENFREEMAP]} />);
  expect(container.querySelector("a")).toBeNull();
  expect(
    screen.getByRole("button", { name: "OpenFreeMap © OpenMapTiles Data from OpenStreetMap" }),
  ).toBeInTheDocument();
});

test("a tap on the credit opens the sources with their links", async () => {
  render(<MapAttribution attributions={[OPENFREEMAP]} />);
  await userEvent.click(screen.getByRole("button", { name: /OpenStreetMap/ }));
  const dialog = screen.getByRole("dialog", { name: "Bronnen van de kaart" });
  const link = within(dialog).getByRole("link", { name: "OpenStreetMap" });
  expect(link).toHaveAttribute("href", "https://www.openstreetmap.org/copyright");
  expect(link).toHaveAttribute("target", "_blank");
  expect(link).toHaveAttribute("rel", "noopener noreferrer");
  expect(
    within(dialog)
      .getAllByRole("link")
      .map((a) => a.textContent),
  ).toEqual(["OpenFreeMap", "© OpenMapTiles", "OpenStreetMap"]);
});

test("renders nothing before the map knows its sources", () => {
  const { container } = render(<MapAttribution attributions={[]} />);
  expect(container).toBeEmptyDOMElement();
});
