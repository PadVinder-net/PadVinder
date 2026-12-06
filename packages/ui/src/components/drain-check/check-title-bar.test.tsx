import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, test, vi } from "vitest";
import { CheckTitleBar } from "./check-title-bar";

test("left, title and right", async () => {
  const left = vi.fn();
  const right = vi.fn();
  render(
    <CheckTitleBar
      left={{ label: "Terug", onClick: left }}
      title="Dieren"
      right={{ label: "Bewaar", onClick: right }}
    />,
  );
  expect(screen.getByText("Dieren")).toBeVisible();
  await userEvent.click(screen.getByRole("button", { name: "Terug" }));
  await userEvent.click(screen.getByRole("button", { name: "Bewaar" }));
  expect(left).toHaveBeenCalled();
  expect(right).toHaveBeenCalled();
});

test("a disabled right button does not fire", () => {
  render(
    <CheckTitleBar
      left={{ label: "Terug", onClick: vi.fn() }}
      title="Dieren"
      right={{ label: "Bewaar", onClick: vi.fn(), disabled: true }}
    />,
  );
  expect(screen.getByRole("button", { name: "Bewaar" })).toBeDisabled();
});

test("pending shows a spinner, keeps the name and disables the button", () => {
  render(
    <CheckTitleBar
      left={{ label: "Terug", onClick: vi.fn(), disabled: true }}
      title="Dieren"
      right={{ label: "Bewaar", onClick: vi.fn(), pending: true }}
    />,
  );
  expect(screen.getByRole("button", { name: "Bewaar" })).toBeDisabled();
  expect(screen.getByRole("button", { name: "Terug" })).toBeDisabled();
  expect(screen.getByRole("status", { name: "Bezig met bewaren" })).toBeInTheDocument();
});

test("a subtitle under the title, and a destructive right button", () => {
  render(
    <CheckTitleBar
      left={{ label: "Annuleer", onClick: vi.fn() }}
      title="Put VBS-001"
      subtitle="Esdoornlaan 12"
      right={{ label: "Verwijder", onClick: vi.fn(), destructive: true }}
    />,
  );
  expect(screen.getByRole("heading", { name: "Put VBS-001" })).toBeVisible();
  expect(screen.getByText("Esdoornlaan 12")).toBeVisible();
  expect(screen.getByRole("button", { name: "Verwijder" })).toHaveClass("text-destructive");
});
