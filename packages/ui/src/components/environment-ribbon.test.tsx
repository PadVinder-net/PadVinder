import { render, screen } from "@testing-library/react";
import { expect, test } from "vitest";
import { EnvironmentRibbon } from "./environment-ribbon";

test("staging shows the ribbon", () => {
  render(<EnvironmentRibbon environment="staging" />);
  expect(screen.getByText("STAGING")).toBeVisible();
});

test.each(["production", "development", undefined] as const)("%s shows nothing", (environment) => {
  const { container } = render(<EnvironmentRibbon environment={environment} />);
  expect(container).toBeEmptyDOMElement();
});

test("compact is a 20×20 corner that still names staging", () => {
  render(<EnvironmentRibbon environment="staging" compact />);
  const label = screen.getByText("STAGING");
  expect(label).toHaveClass("sr-only");
  expect(label.parentElement).toHaveClass("size-5");
});
