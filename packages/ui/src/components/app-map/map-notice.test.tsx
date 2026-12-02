import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, test, vi } from "vitest";
import { MapNotice } from "./map-notice";

test("the notice shows its text as a status and closes with Sluit", async () => {
  const close = vi.fn();
  render(<MapNotice onClose={close}>Je locatie is nu niet te vinden.</MapNotice>);
  expect(screen.getByRole("status")).toHaveTextContent("Je locatie is nu niet te vinden.");
  await userEvent.click(screen.getByRole("button", { name: "Sluit" }));
  expect(close).toHaveBeenCalledOnce();
});
