import { render, screen, within } from "@testing-library/react";
import { expect, test } from "vitest";
import { MapLegend } from "./map-legend";

test("lists the items in order, named by their labels", () => {
  render(
    <MapLegend
      items={[
        { label: "Rondje Noord · 1,1 km", symbol: { kind: "line", color: "#1e88e5" } },
        { label: "niet in een traject", symbol: { kind: "drain", color: null } },
      ]}
    />,
  );
  const list = screen.getByRole("list", { name: "Legenda" });
  expect(
    within(list)
      .getAllByRole("listitem")
      .map((item) => item.textContent),
  ).toEqual(["Rondje Noord · 1,1 km", "niet in een traject"]);
});

test("renders nothing without items", () => {
  const { container } = render(<MapLegend items={[]} />);
  expect(container).toBeEmptyDOMElement();
});
