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
