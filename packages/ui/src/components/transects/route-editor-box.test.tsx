import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, test, vi } from "vitest";
import { RouteEditorBox } from "./route-editor-box";

function renderBox(props: Partial<React.ComponentProps<typeof RouteEditorBox>> = {}) {
  const handlers = { onUndo: vi.fn(), onStartOver: vi.fn(), onRetry: vi.fn() };
  const view = render(<RouteEditorBox status="ready" canUndo {...handlers} {...props} />);
  return { ...handlers, ...view };
}

test("the editor box disables its buttons until the network is ready", () => {
  const { container, rerender, ...h } = renderBox({ status: "loading" });
  expect(container.querySelector("[data-route-editor]")!.getAttribute("data-route-editor")).toBe(
    "loading",
  );
  expect(screen.getByText("Straten en paden laden…")).toBeTruthy();
  expect(screen.getByRole("button", { name: "Ongedaan maken" })).toBeDisabled();
  expect(screen.getByRole("button", { name: "Opnieuw" })).toBeDisabled();
  rerender(<RouteEditorBox status="ready" canUndo={false} {...h} />);
  expect(screen.getByRole("button", { name: "Ongedaan maken" })).toBeDisabled();
  expect(screen.getByRole("button", { name: "Opnieuw" })).toBeEnabled();
});

test("ready buttons call their handlers", async () => {
  const { onUndo, onStartOver } = renderBox();
  await userEvent.click(screen.getByRole("button", { name: "Ongedaan maken" }));
  await userEvent.click(screen.getByRole("button", { name: "Opnieuw" }));
  expect(onUndo).toHaveBeenCalledOnce();
  expect(onStartOver).toHaveBeenCalledOnce();
});

test("failed shows the text and retries", async () => {
  const { onRetry } = renderBox({ status: "failed" });
  expect(screen.getByText("De straten en paden konden niet laden.")).toBeTruthy();
  await userEvent.click(screen.getByRole("button", { name: "Probeer opnieuw" }));
  expect(onRetry).toHaveBeenCalledOnce();
});

test("a limit message shows as a status under the instructions", () => {
  renderBox({ limitMessage: "Een traject kan niet meer dan 50 punten hebben." });
  expect(screen.getByRole("status").textContent).toBe(
    "Een traject kan niet meer dan 50 punten hebben.",
  );
  expect(screen.getByText(/^Klik op de kaart om punten te zetten\./)).toBeTruthy();
});
