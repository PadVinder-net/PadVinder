import { expect, test } from "vitest";
import { render } from "vitest-browser-react";
import { MAP_FIXTURE_CENTER, defaultMapStyleUrl } from "./base-map";
import { MapView } from "./map-view";

// Runs in a real browser with WebGL (pnpm test:visual), never in jsdom.

async function renderIdleMap(ariaLabel?: string) {
  const screen = await render(
    <div style={{ width: 600, height: 400 }}>
      <MapView ariaLabel={ariaLabel} view={{ center: MAP_FIXTURE_CENTER, zoom: 16 }} />
    </div>,
  );
  await expect
    .poll(
      () => screen.container.querySelector("[data-map-state]")?.getAttribute("data-map-state"),
      {
        timeout: 90_000,
      },
    )
    .toBe("idle");
  return screen;
}

test("a map whose style does not load says so", async () => {
  const screen = await render(
    <div style={{ width: 600, height: 400 }}>
      <MapView
        styleUrl="/map-fixture/missing-style.json"
        view={{ center: MAP_FIXTURE_CENTER, zoom: 16 }}
      />
    </div>,
  );
  await expect
    .element(screen.getByText("De kaart kan nu niet laden. Probeer het later opnieuw."))
    .toBeVisible();
  expect(screen.container.querySelector("[data-map-state]")?.getAttribute("data-map-state")).toBe(
    "error",
  );
});

test("the visual tests get the fixture style by default", () => {
  expect(defaultMapStyleUrl()).toBe("/map-fixture/style.json");
});

test("shows OpenStreetMap's attribution with the link to its copyright page", async () => {
  const screen = await renderIdleMap();
  const link = screen.container.querySelector<HTMLAnchorElement>(
    'a[href="https://www.openstreetmap.org/copyright"]',
  );
  expect(link).not.toBeNull();
  await expect.element(link!).toBeVisible();
});

test("the map region and the canvas are labelled in Dutch", async () => {
  const screen = await renderIdleMap("Kaart van de putten");
  await expect.element(screen.getByRole("region", { name: "Kaart van de putten" })).toBeVisible();
  expect(screen.container.querySelector("canvas")?.getAttribute("aria-label")).toBe("Kaart");
});
