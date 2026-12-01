import { render, screen, within } from "@testing-library/react";
import { expect, test } from "vitest";
import { MAP_COLORS } from "./map-colors";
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

test("a drain far from a street has the orange ring, also without a transect colour", () => {
  const { container } = render(
    <MapLegend
      items={[
        {
          label: "ver van een straat",
          symbol: { kind: "drain", color: null, farFromStreet: true },
        },
        { label: "niet in een traject", symbol: { kind: "drain", color: null } },
      ]}
    />,
  );
  const [far, plain] = Array.from(container.querySelectorAll("circle"));
  expect(far?.getAttribute("stroke")).toBe(MAP_COLORS.farFromStreetRing);
  expect(far?.getAttribute("stroke-width")).toBe("3");
  expect(far?.getAttribute("fill")).toBe(MAP_COLORS.noTransectFill);
  expect(plain?.getAttribute("stroke")).toBe(MAP_COLORS.noTransectRing);
  expect(plain?.getAttribute("stroke-width")).toBe("2");
});
