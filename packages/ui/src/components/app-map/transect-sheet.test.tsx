import { appMapTransectsFixture } from "@padvinder/contracts/fixtures";
import { render, screen } from "@testing-library/react";
import { expect, test } from "vitest";
import { TransectSheet } from "./transect-sheet";

const [rondjeNoord] = appMapTransectsFixture;

test("a route sheet says puttenroute, the drain count and the length", () => {
  render(<TransectSheet transect={{ ...rondjeNoord!, drainCount: 1 }} onClose={() => {}} />);
  expect(screen.getByRole("heading", { name: "Rondje Noord" })).toBeVisible();
  expect(screen.getByText("Puttenroute · Noord")).toBeVisible();
  expect(screen.getByText("1 put · 820 m")).toBeVisible();
  expect(screen.queryByText("Paddentrek Voorbeeldstad")).toBeNull();
});

test("a route of another kind shows only its working group", () => {
  render(
    <TransectSheet
      transect={{ ...rondjeNoord!, kind: "regular" }}
      organizationName="Paddentrek Voorbeeldstad"
      onClose={() => {}}
    />,
  );
  expect(screen.getByText("Noord")).toBeVisible();
  expect(screen.queryByText(/Puttenroute/)).toBeNull();
  expect(screen.getByText("Paddentrek Voorbeeldstad")).toBeVisible();
});
