import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, test, vi } from "vitest";
import { OtherAnimalSheet, type OtherAnimalEntry } from "./other-animal-sheet";

const entries: OtherAnimalEntry[] = [
  { kind: "other", otherName: "muis", label: "muis" },
  { kind: "unknown", label: "Onbekend" },
  { kind: "other", otherName: "egel", label: "egel" },
];

const kamsalamander: OtherAnimalEntry = {
  kind: "species",
  speciesId: "01a204b4-08c8-7753-aab2-dc5ce3aaa0bf",
  label: "kamsalamander",
};

function open(onPick = vi.fn()) {
  render(
    <OtherAnimalSheet
      entries={entries}
      speciesNames={["gewone pad", "bruine kikker"]}
      onPick={onPick}
      onClose={vi.fn()}
    />,
  );
  return onPick;
}

test("does not focus its search field", () => {
  open();
  expect(screen.getByPlaceholderText("Zoek een dier")).not.toHaveFocus();
});

test("lists Onbekend first, then the others in the given order, capitalized", () => {
  open();
  const names = screen.getAllByRole("button", { name: /^Voeg .* toe$/ }).map((b) => b.textContent);
  expect(names).toEqual(["Onbekend+", "Muis+", "Egel+"]);
});

test("picking an entry reports it", async () => {
  const onPick = open();
  await userEvent.click(screen.getByRole("button", { name: "Voeg Egel toe" }));
  expect(onPick).toHaveBeenCalledWith(entries[2]);
});

test("a typed name that is not listed is offered once, normalized", async () => {
  const onPick = open();
  await userEvent.type(screen.getByPlaceholderText("Zoek een dier"), "  Grote  MUIS ");
  const offer = screen.getAllByRole("button", { name: "'grote muis' toevoegen als ander dier" });
  expect(offer).toHaveLength(1);
  expect(offer[0]!.textContent).toMatch(/\+$/);
  await userEvent.click(offer[0]!);
  expect(onPick).toHaveBeenCalledWith({
    kind: "other",
    otherName: "grote muis",
    label: "grote muis",
  });
});

test("no offer when the text matches an entry after normalizing", async () => {
  open();
  await userEvent.type(screen.getByPlaceholderText("Zoek een dier"), " MUIS ");
  expect(screen.queryByText(/toevoegen als ander dier/)).toBeNull();
  expect(screen.getByRole("button", { name: "Voeg Muis toe" })).toBeVisible();
});

test("no offer for the name of an official species, after normalizing", async () => {
  open();
  await userEvent.type(screen.getByPlaceholderText("Zoek een dier"), " Gewone  PAD ");
  expect(screen.queryByText(/toevoegen als ander dier/)).toBeNull();
});

test("no offer when the schema refuses the name", async () => {
  open();
  const field = screen.getByPlaceholderText("Zoek een dier");
  await userEvent.type(field, "a@b");
  expect(screen.queryByText(/toevoegen als ander dier/)).toBeNull();
  await userEvent.clear(field);
  await userEvent.type(field, "x".repeat(51));
  expect(screen.queryByText(/toevoegen als ander dier/)).toBeNull();
});

test("the offer sits right under the search field, above the list", async () => {
  open();
  const field = screen.getByPlaceholderText("Zoek een dier");
  await userEvent.type(field, "m");
  const offer = screen.getByRole("button", { name: "'m' toevoegen als ander dier" });
  expect(offer.closest("li")).toBeNull();
  const list = screen.getByRole("list");
  expect(field.compareDocumentPosition(offer) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(offer.compareDocumentPosition(list) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
});

test("Return picks the typed animal when it is listed", async () => {
  const onPick = open();
  await userEvent.type(screen.getByPlaceholderText("Zoek een dier"), " EGEL {Enter}");
  expect(onPick).toHaveBeenCalledWith(entries[2]);
});

test("Return adds the typed animal when it is not listed", async () => {
  const onPick = open();
  await userEvent.type(screen.getByPlaceholderText("Zoek een dier"), "Grote muis{Enter}");
  expect(onPick).toHaveBeenCalledWith({
    kind: "other",
    otherName: "grote muis",
    label: "grote muis",
  });
});

test("Return does nothing for an official species or an empty field", async () => {
  const onPick = open();
  const field = screen.getByPlaceholderText("Zoek een dier");
  await userEvent.type(field, "{Enter}");
  await userEvent.type(field, "gewone pad{Enter}");
  expect(onPick).not.toHaveBeenCalled();
});

test("a species without a tile is listed, picked by a tap or by its typed name", async () => {
  const onPick = vi.fn();
  render(
    <OtherAnimalSheet
      entries={[{ kind: "unknown", label: "Onbekend" }, kamsalamander]}
      speciesNames={["gewone pad", "kamsalamander"]}
      onPick={onPick}
      onClose={vi.fn()}
    />,
  );
  await userEvent.click(screen.getByRole("button", { name: "Voeg Kamsalamander toe" }));
  expect(onPick).toHaveBeenLastCalledWith(kamsalamander);
  await userEvent.type(screen.getByPlaceholderText("Zoek een dier"), "Kamsalamander{Enter}");
  expect(screen.queryByText(/toevoegen als ander dier/)).toBeNull();
  expect(onPick).toHaveBeenCalledTimes(2);
  expect(onPick).toHaveBeenLastCalledWith(kamsalamander);
});
