import type { StorybookConfig } from "@storybook/react-vite";
import tailwindcss from "@tailwindcss/vite";
import { MAP_FIXTURE_STYLE_URL } from "../src/components/map/base-map";

const config: StorybookConfig = {
  stories: ["../src/**/*.stories.tsx"],
  framework: "@storybook/react-vite",
  // The map always uses the committed fixture here: Storybook never calls OpenFreeMap.
  staticDirs: [{ from: "../map-fixture", to: "/map-fixture" }],
  viteFinal: (viteConfig) => ({
    ...viteConfig,
    define: { ...viteConfig.define, __MAP_STYLE_URL__: JSON.stringify(MAP_FIXTURE_STYLE_URL) },
    plugins: [...(viteConfig.plugins ?? []), tailwindcss()],
  }),
};
export default config;
