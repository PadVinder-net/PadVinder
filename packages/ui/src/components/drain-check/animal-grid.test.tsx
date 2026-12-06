import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, test, vi } from "vitest";
import { AnimalGrid, type AnimalTileModel } from "./animal-grid";

const tiles: AnimalTileModel[] = [
  {
    key: "s1",
    kind: "species",
    speciesId: "a",
    name: "Gewone pad",
    picture: "x.svg",
    alive: 0,
    dead: 0,
  },
  {
    key: "o1",
    kind: "other",
    otherName: "muis",
    name: "muis",
    picture: "x.svg",
    alive: 1,
    dead: 0,
  },
];

test("one tile per model and the other-animal tile", async () => {
  const onOpenOther = vi.fn();
  render(<AnimalGrid tiles={tiles} onChange={vi.fn()} onOpenOther={onOpenOther} />);
  expect(screen.getByText("Gewone pad")).toBeVisible();
  expect(screen.getByText("muis")).toBeVisible();
  await userEvent.click(screen.getByRole("button", { name: /Ander dier/ }));
  expect(onOpenOther).toHaveBeenCalled();
});

test("a change reports the tile's key", async () => {
  const onChange = vi.fn();
  render(<AnimalGrid tiles={tiles} onChange={onChange} onOpenOther={vi.fn()} />);
  await userEvent.click(screen.getAllByRole("button", { name: "+1 levend" })[0]!);
  expect(onChange).toHaveBeenCalledWith("s1", { alive: 1, dead: 0 });
});
