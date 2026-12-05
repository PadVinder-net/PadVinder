import { render, screen } from "@testing-library/react";
import { expect, test } from "vitest";
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from "./breadcrumb";

test("the breadcrumb links to the list; the last item is the current page, not a link", () => {
  render(
    <Breadcrumb>
      <BreadcrumbList>
        <BreadcrumbItem>
          <BreadcrumbLink asChild>
            <a href="/drains">Putten</a>
          </BreadcrumbLink>
        </BreadcrumbItem>
        <BreadcrumbSeparator />
        <BreadcrumbItem>
          <BreadcrumbPage>VBS-011</BreadcrumbPage>
        </BreadcrumbItem>
      </BreadcrumbList>
    </Breadcrumb>,
  );
  const nav = screen.getByRole("navigation", { name: "Kruimelpad" });
  expect(nav).toBeInTheDocument();
  expect(screen.getByRole("link", { name: "Putten" })).toHaveAttribute("href", "/drains");
  expect(screen.getAllByRole("link")).toHaveLength(1);
  expect(screen.getByText("VBS-011")).toHaveAttribute("aria-current", "page");
  // The separator is decoration: hidden from screen readers.
  expect(screen.getAllByRole("listitem").map((item) => item.textContent)).toEqual([
    "Putten",
    "VBS-011",
  ]);
});
