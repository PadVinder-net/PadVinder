// @vitest-environment node
import type { ConfigEnv, UserConfig } from "vite";
import { afterEach, expect, test, vi } from "vitest";
import viteConfig from "./vite.config";

const buildEnv: ConfigEnv = { command: "build", mode: "production" };
const resolve = () => (viteConfig as (env: ConfigEnv) => UserConfig)(buildEnv);

const devEnv: ConfigEnv = { command: "serve", mode: "development" };
const resolveDev = () => (viteConfig as (env: ConfigEnv) => UserConfig)(devEnv);

afterEach(() => vi.unstubAllEnvs());

test("a build needs no PORTAL_PORT", () => {
  vi.stubEnv("PORTAL_PORT", "");
  expect(resolve().base).toBe("/");
});

test("the dev server still requires PORTAL_PORT", () => {
  vi.stubEnv("PORTAL_PORT", "");
  expect(resolveDev).toThrow(/PORTAL_PORT is missing/);
});

test("the dev server uses PORTAL_PORT", () => {
  vi.stubEnv("PORTAL_PORT", "4102");
  expect(resolveDev().server).toMatchObject({ port: 4102, strictPort: true });
});

test("fails the dev server on a PORTAL_PORT that is not a number", () => {
  vi.stubEnv("PORTAL_PORT", "abc");
  expect(resolveDev).toThrow(/PORTAL_PORT/);
});

test("a build uses OpenFreeMap even with MAP_STYLE=fixture", () => {
  vi.stubEnv("MAP_STYLE", "fixture");
  expect(resolve().define?.__MAP_STYLE_URL__).toBe(
    JSON.stringify("https://tiles.openfreemap.org/styles/liberty"),
  );
});

test("the dev server uses the fixture with MAP_STYLE=fixture", () => {
  vi.stubEnv("PORTAL_PORT", "4102");
  vi.stubEnv("MAP_STYLE", "fixture");
  expect(resolveDev().define?.__MAP_STYLE_URL__).toBe(JSON.stringify("/map-fixture/style.json"));
});

test("the dev server refuses an unknown MAP_STYLE", () => {
  vi.stubEnv("PORTAL_PORT", "4102");
  vi.stubEnv("MAP_STYLE", "fixtures");
  expect(resolveDev).toThrow(/MAP_STYLE must be fixture or openfreemap/);
});
