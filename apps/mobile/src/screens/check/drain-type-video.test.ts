import { afterEach, expect, test, vi } from "vitest";
import { drainTypeVideoUrl } from "./drain-type-video";

afterEach(() => vi.unstubAllEnvs());

test("a drain type's video is a file in the app's drain-types folder, not next to the page", () => {
  vi.stubEnv("BASE_URL", "/app/");
  expect(drainTypeVideoUrl("kolk-rond.mp4")).toBe("/app/drain-types/kolk-rond.mp4");
});
