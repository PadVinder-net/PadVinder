import { render, screen } from "@testing-library/react";
import { expect, test } from "vitest";
import { StatusChip } from "./status-chip";

test.each([
  ["recentlyChecked", "Net gecontroleerd"],
  ["canRecheck", "Kan weer"],
  ["due", "Aan de beurt"],
  ["beingWalked", "Wordt nu gelopen"],
] as const)("%s shows %s", (status, text) => {
  render(<StatusChip status={status} />);
  expect(screen.getByText(text)).toBeVisible();
});
