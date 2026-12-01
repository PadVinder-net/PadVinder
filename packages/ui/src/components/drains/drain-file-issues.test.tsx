import { render, screen } from "@testing-library/react";
import { expect, test } from "vitest";
import { DrainFileIssues } from "./drain-file-issues";

test("no note below 200 issues, a file-level line for a file issue", () => {
  render(
    <DrainFileIssues
      issues={[
        { path: "", code: "not_geojson" },
        { path: "features.2.geometry", code: "no_point" },
      ]}
    />,
  );
  expect(screen.getByText("Dit is geen GeoJSON-bestand met punten.")).toBeVisible();
  expect(screen.getByText("Rij 3: geen punt.")).toBeVisible();
  expect(screen.queryByText("Dit zijn de eerste 200 fouten.")).toBeNull();
});
