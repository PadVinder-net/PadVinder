import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, test, vi } from "vitest";
import { TransectFields } from "./transect-fields";

const groups = [{ id: "wg-noord", name: "Noord" }];

function renderFields(props: Partial<React.ComponentProps<typeof TransectFields>> = {}) {
  return render(
    <TransectFields
      name=""
      onNameChange={() => {}}
      workingGroups={groups}
      workingGroupId="wg-noord"
      onWorkingGroupChange={() => {}}
      {...props}
    />,
  );
}

test("the Puttenroute checkbox is checked and cannot be changed; ⓘ shows the text", async () => {
  renderFields();
  expect(screen.getByRole("checkbox", { name: "Puttenroute" })).toBeChecked();
  expect(screen.getByRole("checkbox", { name: "Puttenroute" })).toBeDisabled();
  const info = screen.getByRole("button", { name: "Wat is een puttenroute?" });
  expect(info.getAttribute("aria-expanded")).toBe("false");
  await userEvent.click(info);
  expect(info.getAttribute("aria-expanded")).toBe("true");
  expect(
    screen.getByText(/^Een puttenroute is een traject om putten te controleren\./),
  ).toBeVisible();
});

test("the name is reported, its error shown, and a single working group is disabled", async () => {
  const onNameChange = vi.fn();
  renderFields({ onNameChange, nameError: "Geef het traject een naam." });
  await userEvent.type(screen.getByRole("textbox", { name: "Naam" }), "a");
  expect(onNameChange).toHaveBeenCalledWith("a");
  expect(screen.getByRole("alert").textContent).toBe("Geef het traject een naam.");
  expect(screen.getByRole("combobox", { name: "Werkgroep" })).toBeDisabled();
});
