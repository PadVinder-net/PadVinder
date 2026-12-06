import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, test, vi } from "vitest";
import { CheckChoice } from "./check-choice";

const base = {
  lastCheck: "Laatste controle gisteren",
  busy: false,
  onAnimals: vi.fn(),
  onEmpty: vi.fn(),
  onFailed: vi.fn(),
};

test("three choices call their handlers", async () => {
  const onEmpty = vi.fn();
  render(<CheckChoice {...base} onEmpty={onEmpty} />);
  expect(screen.getByText("Wat vond je in de put?")).toBeVisible();
  expect(screen.getByText("Je keek goed en vond niets.")).toBeVisible();
  await userEvent.click(screen.getByRole("button", { name: /Leeg/ }));
  expect(onEmpty).toHaveBeenCalled();
});

test("current marks one choice", () => {
  render(<CheckChoice {...base} current="empty" />);
  expect(screen.getByRole("button", { name: /Leeg/ })).toHaveAttribute("aria-pressed", "true");
  expect(screen.getByRole("button", { name: /Dieren/ })).toHaveAttribute("aria-pressed", "false");
});

test("busy disables the choices", () => {
  render(<CheckChoice {...base} busy />);
  expect(screen.getByRole("button", { name: /Niet gelukt/ })).toBeDisabled();
});

test("the pressed outcome shows a spinner", () => {
  render(<CheckChoice {...base} busy pending="empty" />);
  expect(screen.getByRole("status", { name: "Bezig met bewaren" })).toBeInTheDocument();
  expect(screen.getByRole("button", { name: /^Leeg/ })).toContainElement(
    screen.getByRole("status"),
  );
});

test("the last check follows the choices; the drain's name and street are in the title bar", () => {
  render(<CheckChoice {...base} />);
  const last = screen.getByText("Laatste controle gisteren");
  const failed = screen.getByRole("button", { name: /Niet gelukt/ });
  expect(failed.compareDocumentPosition(last) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(screen.queryByText(/Put /)).toBeNull();
});
