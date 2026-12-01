import { expect, type Page } from "@playwright/test";

/**
 * Clicks the map region named `label` at a position, through the real canvas. The dev server
 * registers each map as `window.padvinderMaps[label]`, which projects the position to a pixel
 * inside the canvas.
 */
export async function clickMapAt(
  page: Page,
  label: string,
  position: { longitude: number; latitude: number },
): Promise<void> {
  const region = page.getByRole("region", { name: label });
  await expect(region).toHaveAttribute("data-map-state", "idle", { timeout: 30_000 });
  const point = await page.evaluate(
    ({ label, longitude, latitude }) => {
      const maps = (
        window as unknown as {
          padvinderMaps?: Record<
            string,
            { project(p: [number, number]): { x: number; y: number } }
          >;
        }
      ).padvinderMaps;
      const map = maps?.[label];
      if (!map) throw new Error(`No dev handle for the map "${label}".`);
      const { x, y } = map.project([longitude, latitude]);
      return { x, y };
    },
    { label, ...position },
  );
  // Playwright scrolls the canvas into view before it clicks, which the map can need: it may be
  // taller than the window.
  await region.locator("canvas").first().click({ position: point });
}
