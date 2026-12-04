import { render } from "@testing-library/react";
import type { ReactNode } from "react";
import { expect, test, vi } from "vitest";
import { checkFixtureNow } from "../drain-check/fixtures";
import { DrainPopup } from "./drain-popup";
import { drainTableFixture } from "./fixtures";

// A MapLibre popup needs a map; the test only reads what it shows.
vi.mock("react-map-gl/maplibre", () => ({
  Popup: ({ children }: { children: ReactNode }) => <div>{children}</div>,
}));

test("the popup shows the drain's details first, then its status and the last check", () => {
  const { container } = render(
    <DrainPopup
      drain={{
        municipalId: "VBS-001",
        street: "Esdoornlaan",
        houseNumber: "14",
        type: "kolk rond",
        transectNames: ["Rondje Noord"],
        position: { longitude: 5.174208, latitude: 52.031139 },
        checkStatus: drainTableFixture[0]!.checkStatus,
      }}
      now={checkFixtureNow}
      onClose={() => {}}
    />,
  );
  expect(container.textContent).toBe(
    "VBS-001Esdoornlaan, bij 14Type: kolk rondTrajecten: Rondje Noord" +
      "Net gecontroleerdLaatste controle gisteren",
  );
});
