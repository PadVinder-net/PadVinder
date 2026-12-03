import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, test, vi } from "vitest";
import { CountButton } from "./count-button";

test("at 0 it is a plain button that counts to 1", async () => {
  const onChange = vi.fn();
  render(<CountButton tone="alive" count={0} onChange={onChange} />);
  await userEvent.click(screen.getByRole("button", { name: "+1 levend" }));
  expect(onChange).toHaveBeenCalledWith(1);
});

test("above 0 it is a counter with its label", async () => {
  const onChange = vi.fn();
  render(<CountButton tone="dead" count={3} onChange={onChange} />);
  expect(screen.getByText("3")).toBeVisible();
  expect(screen.getByText("dood")).toBeVisible();
  await userEvent.click(screen.getByRole("button", { name: "Een erbij" }));
  expect(onChange).toHaveBeenLastCalledWith(4);
  await userEvent.click(screen.getByRole("button", { name: "Een minder" }));
  expect(onChange).toHaveBeenLastCalledWith(2);
});

test("back to 0 turns into the plain button again", async () => {
  function Harness() {
    return <Stateful />;
  }
  const { useState } = await import("react");
  function Stateful() {
    const [n, setN] = useState(0);
    return <CountButton tone="alive" count={n} onChange={setN} />;
  }
  render(<Harness />);
  await userEvent.click(screen.getByRole("button", { name: "+1 levend" }));
  expect(screen.getByText("levend")).toBeVisible();
  await userEvent.click(screen.getByRole("button", { name: "Een minder" }));
  expect(screen.getByRole("button", { name: "+1 levend" })).toBeVisible();
});
