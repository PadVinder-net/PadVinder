import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, test, vi } from "vitest";
import { FilterBadges } from "./filter-badges";

test("the badges are one radio group and report the chosen value", async () => {
  const onChange = vi.fn();
  render(
    <FilterBadges
      label="Filter"
      value="all"
      onChange={onChange}
      items={[
        { value: "all", label: "Alles" },
        { value: "farFromStreet", label: "Ver van een straat" },
      ]}
    />,
  );
  expect(screen.getByRole("radiogroup", { name: "Filter" })).toBeTruthy();
  expect(screen.getByRole("radio", { name: "Alles" }).getAttribute("aria-checked")).toBe("true");
  expect(
    screen.getByRole("radio", { name: "Ver van een straat" }).getAttribute("aria-checked"),
  ).toBe("false");
  await userEvent.click(screen.getByRole("radio", { name: "Ver van een straat" }));
  expect(onChange).toHaveBeenCalledWith("farFromStreet");
});
