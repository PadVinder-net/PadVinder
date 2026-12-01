import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { playwright } from "@vitest/browser-playwright";
import { defineConfig } from "vitest/config";
import { MAP_FIXTURE_STYLE_URL } from "./src/components/map/base-map";
import { mapFixturePlugin } from "./vite-map-fixture";

// Visual tests of every Storybook story. Not a project of the root Vitest config, so
// `pnpm test` never runs them: they only pass in the Playwright Docker image, whose fonts
// and rendering the reference screenshots were made with (`pnpm test:visual:docker`).
export default defineConfig({
  root: import.meta.dirname,
  // The same plugins Storybook uses: its React framework and Tailwind (.storybook/main.ts).
  plugins: [react(), tailwindcss(), mapFixturePlugin()],
  define: { __MAP_STYLE_URL__: JSON.stringify(MAP_FIXTURE_STYLE_URL) },
  test: {
    name: "ui-visual",
    include: ["src/**/*.visual.test.tsx", "src/**/*.browser.test.tsx"],
    // A map in SwiftShader takes long to draw under amd64 emulation.
    testTimeout: 120_000,
    setupFiles: [".storybook/visual-setup.ts"],
    browser: {
      enabled: true,
      headless: true,
      // WebGL for the maps, rendered in software so it is the same on every machine.
      provider: playwright({ launchOptions: { args: ["--use-angle=swiftshader"] } }),
      instances: [{ browser: "chromium" }],
      // A phone: the mobile app is phone only.
      viewport: { width: 390, height: 844 },
    },
  },
});
