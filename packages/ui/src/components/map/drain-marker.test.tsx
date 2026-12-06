import { render } from "@testing-library/react";
import { expect, test } from "vitest";
import { DrainMarker } from "./drain-marker";
import { drainProperties } from "./features";

test("draws the map's marker: its fill, ring, radius and number", () => {
  const drain = { variant: "numbered", color: "#2563eb", number: 3 } as const;
  const marker = drainProperties({ ...drain, id: "" });
  const { container } = render(<DrainMarker drain={drain} />);
  const circle = container.querySelector("circle")!;
  expect(circle).toHaveAttribute("fill", marker.fill);
  expect(circle).toHaveAttribute("stroke", marker.stroke);
  // SVG centers the stroke on the radius; MapLibre draws it outside.
  expect(Number(circle.getAttribute("r"))).toBe(marker.radius + marker.strokeWidth / 2);
  expect(container.querySelector("text")).toHaveTextContent("3");
});

test("the next drain is larger with a thick ring, as on the map", () => {
  const { container } = render(
    <DrainMarker drain={{ variant: "numbered", color: "#2563eb", number: 3, next: true }} />,
  );
  const next = drainProperties({ id: "", variant: "numbered", color: "#2563eb", next: true });
  expect(container.querySelector("circle")).toHaveAttribute(
    "stroke-width",
    String(next.strokeWidth),
  );
  expect(Number(container.querySelector("circle")!.getAttribute("r"))).toBe(
    next.radius + next.strokeWidth / 2,
  );
});

test("a drain without a number has no label", () => {
  const { container } = render(<DrainMarker drain={{ variant: "numbered", color: null }} />);
  expect(container.querySelector("text")).toBeNull();
});
