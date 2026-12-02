import { appMapDrainsFixture, appMapRondjeNoord } from "@padvinder/contracts/fixtures";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, test, vi } from "vitest";
import { DrainSheet } from "./drain-sheet";

const [, drainOnTwoRoutes, , , , drainWithoutAnything] = appMapDrainsFixture;

test("a drain sheet shows the number, street, type and its routes; only shown routes are buttons", async () => {
  const open = vi.fn();
  render(<DrainSheet drain={drainOnTwoRoutes!} onOpenTransect={open} onClose={() => {}} />);
  expect(screen.getByRole("heading", { name: "Put VBS-002" })).toBeVisible();
  expect(screen.getByText("Esdoornlaan, bij 14")).toBeVisible();
  expect(screen.getByText("Type: kolk 300x500")).toBeVisible();
  await userEvent.click(screen.getByRole("button", { name: "Rondje Noord · Noord" }));
  expect(open).toHaveBeenCalledWith(appMapRondjeNoord.id);
  expect(screen.queryByRole("button", { name: /Berkenpad/ })).toBeNull();
  expect(screen.getByText("Berkenpad · Zuid")).toBeVisible();
});

test("a drain without street or type leaves both lines out", () => {
  render(<DrainSheet drain={drainWithoutAnything!} onOpenTransect={() => {}} onClose={() => {}} />);
  expect(screen.getByRole("heading", { name: "Put VBS-006" })).toBeVisible();
  expect(screen.queryByText(/Type:/)).toBeNull();
  expect(screen.queryByText("–")).toBeNull();
  expect(screen.queryByRole("button", { name: /·/ })).toBeNull();
});

test("the organization line shows only when given", () => {
  const { rerender } = render(
    <DrainSheet drain={drainOnTwoRoutes!} onOpenTransect={() => {}} onClose={() => {}} />,
  );
  expect(screen.queryByText("Paddentrek Voorbeeldstad")).toBeNull();
  rerender(
    <DrainSheet
      drain={drainOnTwoRoutes!}
      organizationName="Paddentrek Voorbeeldstad"
      onOpenTransect={() => {}}
      onClose={() => {}}
    />,
  );
  expect(screen.getByText("Paddentrek Voorbeeldstad")).toBeVisible();
});

test("the close button is labelled Sluit", async () => {
  const close = vi.fn();
  render(<DrainSheet drain={drainOnTwoRoutes!} onOpenTransect={() => {}} onClose={close} />);
  expect(screen.getByRole("region", { name: "Put VBS-002" })).toBeVisible();
  await userEvent.click(screen.getByRole("button", { name: "Sluit" }));
  expect(close).toHaveBeenCalledOnce();
});
