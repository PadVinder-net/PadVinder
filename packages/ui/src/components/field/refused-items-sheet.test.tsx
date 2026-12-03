import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, test, vi } from "vitest";
import { RefusedItemsSheet, type RefusedItem } from "./refused-items-sheet";

const items: RefusedItem[] = [
  {
    id: "check-1",
    kind: "check",
    label: "Put 0412",
    time: "21:05",
    outcome: "Leeg",
    reason: "Je veiligheidstoets is niet meer geldig.",
  },
  {
    id: "round-1",
    kind: "round",
    label: "Ronde op Oude Postweg",
    time: "20:40",
    reason: "Deze put of ronde bestaat niet meer.",
  },
];

test("lists each item with its time, outcome and reason under Niet bewaard", () => {
  render(<RefusedItemsSheet items={items} onRemove={() => {}} onClose={() => {}} />);
  const sheet = screen.getByRole("dialog", { name: "Niet bewaard" });
  expect(within(sheet).getByText("Put 0412 · 21:05 · Leeg")).toBeVisible();
  expect(within(sheet).getByText("Je veiligheidstoets is niet meer geldig.")).toBeVisible();
  expect(within(sheet).getByText("Ronde op Oude Postweg · 20:40")).toBeVisible();
  expect(within(sheet).getAllByRole("button", { name: "Verwijder" })).toHaveLength(2);
});

test("Verwijder asks first, and removes only after the question is confirmed", async () => {
  const onRemove = vi.fn();
  render(<RefusedItemsSheet items={items} onRemove={onRemove} onClose={() => {}} />);
  await userEvent.click(screen.getAllByRole("button", { name: "Verwijder" })[0]!);
  const question = screen.getByRole("alertdialog");
  expect(question).toHaveTextContent(
    "Weet je zeker dat je deze controle verwijdert?Hij is niet bewaard.",
  );
  expect(onRemove).not.toHaveBeenCalled();
  await userEvent.click(within(question).getByRole("button", { name: "Annuleer" }));
  expect(onRemove).not.toHaveBeenCalled();

  await userEvent.click(screen.getAllByRole("button", { name: "Verwijder" })[0]!);
  await userEvent.click(
    within(screen.getByRole("alertdialog")).getByRole("button", { name: "Verwijder" }),
  );
  expect(onRemove).toHaveBeenCalledWith("check-1");
});

test("a round item asks about the round", async () => {
  render(<RefusedItemsSheet items={items} onRemove={() => {}} onClose={() => {}} />);
  await userEvent.click(screen.getAllByRole("button", { name: "Verwijder" })[1]!);
  expect(screen.getByRole("alertdialog")).toHaveTextContent(
    "Weet je zeker dat je deze ronde verwijdert?Hij is niet bewaard.",
  );
});
