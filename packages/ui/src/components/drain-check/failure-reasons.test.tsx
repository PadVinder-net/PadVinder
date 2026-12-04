import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, test, vi } from "vitest";
import { FailureReasons } from "./failure-reasons";

test("five reasons; picking one reports it", async () => {
  const onChange = vi.fn();
  render(<FailureReasons reason={null} text="" onChange={onChange} />);
  expect(screen.getAllByRole("radio")).toHaveLength(5);
  await userEvent.click(screen.getByRole("radio", { name: "Te druk verkeer" }));
  expect(onChange).toHaveBeenCalledWith({ reason: "traffic", text: "" });
});

test("Anders shows a required text field", async () => {
  const onChange = vi.fn();
  render(<FailureReasons reason="other" text="" onChange={onChange} />);
  const field = screen.getByLabelText("Wat ging er mis?");
  expect(field).toBeRequired();
  await userEvent.type(field, "a");
  expect(onChange).toHaveBeenCalledWith({ reason: "other", text: "a" });
});

test("no text field for other reasons", () => {
  render(<FailureReasons reason="traffic" text="" onChange={vi.fn()} />);
  expect(screen.queryByLabelText("Wat ging er mis?")).toBeNull();
});
