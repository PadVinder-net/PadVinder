import { defineConfig } from "vitest/config";
import { MAP_FIXTURE_STYLE_URL } from "../../packages/ui/src/components/map/base-map.ts";

export default defineConfig({
  define: {
    __APP_VERSION__: JSON.stringify("2027.0.0"),
    __APP_BUILD__: JSON.stringify("dev"),
    __GIT_COMMIT__: JSON.stringify("dev"),
    __PORTAL_DEV_PORT__: "null",
    // Never fetched: the screen tests replace MapView with a stub.
    __MAP_STYLE_URL__: JSON.stringify(MAP_FIXTURE_STYLE_URL),
  },
  test: {
    name: "mobile",
    environment: "jsdom",
    setupFiles: ["./vitest.setup.ts"],
  },
});
