import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { expect, test } from "vitest";
import { ResultsScreen } from "./results-screen";
import { TonightScreen } from "./tonight-screen";

test.each([
  ["Vanavond", TonightScreen],
  ["Resultaten", ResultsScreen],
])("%s is a placeholder with a title", (title, Screen) => {
  render(
    <MemoryRouter>
      <Screen />
    </MemoryRouter>,
  );
  expect(screen.getByRole("heading", { level: 1, name: title })).toBeVisible();
  expect(screen.getByText("Komt binnenkort.")).toBeVisible();
});
