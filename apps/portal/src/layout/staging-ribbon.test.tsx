import { QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import { expect, test } from "vitest";
import { createTestQueryClient, mockFetch } from "@padvinder/api-client/testing";
import { StagingRibbon } from "./staging-ribbon";

test("the ribbon follows the API's environment", async () => {
  mockFetch({
    "/api/version": { minimumAppVersion: "2027.0.0", commit: "x", environment: "staging" },
  });
  render(
    <QueryClientProvider client={createTestQueryClient()}>
      <StagingRibbon />
    </QueryClientProvider>,
  );
  expect(await screen.findByText("STAGING")).toBeVisible();
});
