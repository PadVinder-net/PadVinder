import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, test, vi } from "vitest";
import { MAP_COLORS } from "../map/map-colors";
import { LocationButton } from "./location-button";

test("the location button says it is waiting and pressed", async () => {
  const click = vi.fn();
  const { rerender } = render(<LocationButton state="off" onClick={click} />);
  const button = screen.getByRole("button", { name: "Mijn locatie" });
  expect(button).toHaveAttribute("aria-busy", "false");
  expect(button).toHaveAttribute("aria-pressed", "false");
  await userEvent.click(button);
  expect(click).toHaveBeenCalledOnce();
  rerender(<LocationButton state="waiting" onClick={click} />);
  expect(screen.getByRole("button", { name: "Mijn locatie" })).toHaveAttribute("aria-busy", "true");
  rerender(<LocationButton state="showing" onClick={click} />);
  expect(screen.getByRole("button", { name: "Mijn locatie" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
});

test("the button shows the same blue as the dot on the map", () => {
  const { container, rerender } = render(<LocationButton state="showing" onClick={() => {}} />);
  const icon = container.querySelector("svg")!;
  expect(icon).toHaveAttribute("fill", MAP_COLORS.location);
  expect(icon).toHaveAttribute("stroke", MAP_COLORS.location);
  rerender(<LocationButton state="waiting" onClick={() => {}} />);
  expect(container.querySelector("[aria-hidden='true']")).toHaveStyle({
    borderTopColor: MAP_COLORS.location,
  });
});
