import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, test, vi } from "vitest";
import { EmailForm } from "./email-form";

test("an address without @ shows the message and does not submit", async () => {
  const onSubmit = vi.fn();
  render(<EmailForm onSubmit={onSubmit} pending={false} />);
  await userEvent.type(screen.getByLabelText("E-mailadres"), "noor");
  await userEvent.click(screen.getByRole("button", { name: "Stuur code" }));
  expect(screen.getByText("Vul een geldig e-mailadres in.")).toBeVisible();
  expect(onSubmit).not.toHaveBeenCalled();
});
test("trims the address", async () => {
  const onSubmit = vi.fn();
  render(<EmailForm onSubmit={onSubmit} pending={false} />);
  await userEvent.type(screen.getByLabelText("E-mailadres"), " noor@example.test ");
  await userEvent.click(screen.getByRole("button", { name: "Stuur code" }));
  expect(onSubmit).toHaveBeenCalledExactlyOnceWith("noor@example.test");
});
test("the input asks the phone for an email keyboard", () => {
  render(<EmailForm onSubmit={vi.fn()} pending={false} />);
  const input = screen.getByLabelText("E-mailadres");
  expect(input).toHaveAttribute("type", "email");
  expect(input).toHaveAttribute("autocomplete", "email");
  expect(input).toHaveAttribute("inputmode", "email");
});
test("the field has the focus when the form appears", () => {
  render(<EmailForm onSubmit={vi.fn()} pending={false} />);
  expect(screen.getByLabelText("E-mailadres")).toHaveFocus();
});
test("shows the heading, the text and a server error", () => {
  render(<EmailForm onSubmit={vi.fn()} pending={false} error="Het lukt nu niet." />);
  expect(screen.getByRole("heading", { name: "Log in bij PadVinder" })).toBeVisible();
  expect(screen.getByText("Vul je e-mailadres in. Je krijgt een code per mail.")).toBeVisible();
  expect(screen.getByRole("alert")).toHaveTextContent("Het lukt nu niet.");
});
test("the button is disabled while pending", () => {
  render(<EmailForm onSubmit={vi.fn()} pending />);
  expect(screen.getByRole("button", { name: "Even geduld…" })).toBeDisabled();
});

test("EmailForm shows the notice", () => {
  render(<EmailForm onSubmit={() => {}} pending={false} notice="Je account is verwijderd." />);
  expect(screen.getByText("Je account is verwijderd.")).toBeVisible();
});
test("starts with the address from the hash, as a mail's link gives it, and sends it", async () => {
  window.history.replaceState(null, "", "/app/#email=noor%40example.test");
  const onSubmit = vi.fn();
  render(<EmailForm onSubmit={onSubmit} pending={false} />);
  expect(screen.getByLabelText("E-mailadres")).toHaveValue("noor@example.test");
  await userEvent.click(screen.getByRole("button", { name: "Stuur code" }));
  expect(onSubmit).toHaveBeenCalledExactlyOnceWith("noor@example.test");
});
test("keeps the typed address in the hash, and removes it when the field is empty", async () => {
  window.history.replaceState(null, "", "/app/#step=x");
  render(<EmailForm onSubmit={vi.fn()} pending={false} />);
  const input = screen.getByLabelText("E-mailadres");
  await userEvent.type(input, "noor@");
  expect(window.location.hash).toBe("#step=x&email=noor%40");
  await userEvent.clear(input);
  expect(window.location.hash).toBe("#step=x");
});
test("follows the address when the hash changes from outside", () => {
  render(<EmailForm onSubmit={vi.fn()} pending={false} />);
  act(() => {
    window.history.replaceState(null, "", "/app/#email=sem%40example.test");
    window.dispatchEvent(new HashChangeEvent("hashchange"));
  });
  expect(screen.getByLabelText("E-mailadres")).toHaveValue("sem@example.test");
});
test("takes typing on a plain anchor, and leaves the anchor alone", async () => {
  window.history.replaceState(null, "", "/app/#section");
  render(<EmailForm onSubmit={vi.fn()} pending={false} />);
  await userEvent.type(screen.getByLabelText("E-mailadres"), "noor");
  expect(screen.getByLabelText("E-mailadres")).toHaveValue("noor");
  expect(window.location.hash).toBe("#section");
});
