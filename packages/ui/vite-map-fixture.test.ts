// @vitest-environment node
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { MAP_FIXTURE_STYLE_URL, OPENFREEMAP_STYLE_URL } from "./src/components/map/base-map";
import { createMapFixtureHandler, mapStyleUrlFor } from "./vite-map-fixture";

let root: string;
let server: Server;
let base: string;
const style = JSON.stringify({ version: 8, layers: [] });

beforeAll(async () => {
  root = mkdtempSync(join(tmpdir(), "map-fixture-test-"));
  const dir = join(root, "fixture");
  mkdirSync(join(dir, "fonts", "Noto Sans Regular"), { recursive: true });
  mkdirSync(join(dir, "tiles", "14", "1"), { recursive: true });
  mkdirSync(join(dir, "sprites"), { recursive: true });
  writeFileSync(join(dir, "style.json"), style);
  writeFileSync(join(dir, "fonts", "Noto Sans Regular", "0-255.pbf"), "glyphs");
  writeFileSync(join(dir, "tiles", "14", "1", "2.pbf"), "tile");
  writeFileSync(join(dir, "sprites", "ofm.png"), "png");
  writeFileSync(join(root, "package.json"), "{}");
  writeFileSync(join(root, "secret"), "secret");

  const handler = createMapFixtureHandler(dir);
  server = createServer((req, res) => {
    const prefix = "/map-fixture";
    if (!req.url?.startsWith(prefix)) {
      res.statusCode = 404;
      res.end();
      return;
    }
    // Like Connect's mount: the handler sees the path after the mount point.
    req.url = req.url.slice(prefix.length) || "/";
    handler(req, res, () => {
      res.statusCode = 418;
      res.end("next");
    });
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(async () => {
  await new Promise((done) => server.close(done));
  rmSync(root, { recursive: true, force: true });
});

// fetch normalizes dot segments, so the traversal tests use a raw request.
function rawGet(path: string): Promise<number> {
  return new Promise((resolve, reject) => {
    const { port } = server.address() as AddressInfo;
    import("node:http").then(({ request }) => {
      request({ host: "127.0.0.1", port, path, method: "GET" }, (res) => {
        res.resume();
        resolve(res.statusCode ?? 0);
      })
        .on("error", reject)
        .end();
    });
  });
}

describe("createMapFixtureHandler", () => {
  test("serves the style as JSON", async () => {
    const res = await fetch(`${base}/map-fixture/style.json`);
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("application/json");
    expect(res.headers.get("cache-control")).toBe("no-cache");
    expect(await res.text()).toBe(style);
  });

  test("serves a tile and a glyph range by their encoded path", async () => {
    const glyphs = await fetch(`${base}/map-fixture/fonts/Noto%20Sans%20Regular/0-255.pbf`);
    expect(glyphs.status).toBe(200);
    expect(glyphs.headers.get("content-type")).toBe("application/x-protobuf");
    const tile = await fetch(`${base}/map-fixture/tiles/14/1/2.pbf`);
    expect(tile.status).toBe(200);
    const sprite = await fetch(`${base}/map-fixture/sprites/ofm.png`);
    expect(sprite.headers.get("content-type")).toBe("image/png");
  });

  test.each([
    "/map-fixture/../package.json",
    "/map-fixture/%2e%2e/package.json",
    "/map-fixture/fonts/%2e%2e%2f%2e%2e%2fsecret",
  ])("never serves %s from outside the directory", async (path) => {
    expect(await rawGet(path)).toBe(404);
  });

  test("a missing file is 404", async () => {
    expect((await fetch(`${base}/map-fixture/nope.json`)).status).toBe(404);
  });

  test("a malformed escape is 400", async () => {
    expect(await rawGet("/map-fixture/%E0%A4%A")).toBe(400);
  });

  test("HEAD is answered and other methods go on", async () => {
    expect((await fetch(`${base}/map-fixture/style.json`, { method: "HEAD" })).status).toBe(200);
    expect((await fetch(`${base}/map-fixture/style.json`, { method: "POST" })).status).toBe(418);
  });
});

describe("mapStyleUrlFor", () => {
  test("a build is always OpenFreeMap", () => {
    expect(mapStyleUrlFor({ command: "build", mapStyle: "fixture" })).toBe(OPENFREEMAP_STYLE_URL);
  });

  test("the dev server uses the fixture only when asked", () => {
    expect(mapStyleUrlFor({ command: "serve", mapStyle: "fixture" })).toBe(MAP_FIXTURE_STYLE_URL);
    for (const mapStyle of [undefined, "", "openfreemap"]) {
      expect(mapStyleUrlFor({ command: "serve", mapStyle })).toBe(OPENFREEMAP_STYLE_URL);
    }
  });

  test("refuses another value", () => {
    expect(() => mapStyleUrlFor({ command: "serve", mapStyle: "fixtures" })).toThrow(
      /MAP_STYLE must be fixture or openfreemap/,
    );
  });
});
