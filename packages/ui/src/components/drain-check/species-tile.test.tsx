import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, test, vi } from "vitest";
import { SpeciesTile } from "./species-tile";

test("alive and dead are counted apart", async () => {
  const onChange = vi.fn();
  render(<SpeciesTile name="Gewone pad" picture="x.svg" alive={2} dead={0} onChange={onChange} />);
  expect(screen.getByText("Gewone pad")).toBeVisible();
  await userEvent.click(screen.getByRole("button", { name: "+1 dood" }));
  expect(onChange).toHaveBeenCalledWith({ alive: 2, dead: 1 });
  await userEvent.click(screen.getByRole("button", { name: "Een levend erbij" }));
  expect(onChange).toHaveBeenLastCalledWith({ alive: 3, dead: 0 });
});

test("only the tapped button is a counter", () => {
  render(<SpeciesTile name="Gewone pad" picture="x.svg" alive={3} dead={0} onChange={vi.fn()} />);
  const tile = screen.getByRole("group", { name: "Gewone pad" });
  expect(within(tile).getByText("levend")).toBeVisible();
  expect(within(tile).getByRole("button", { name: "+1 dood" })).toBeVisible();
});
