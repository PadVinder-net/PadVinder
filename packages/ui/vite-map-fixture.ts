import { createReadStream, statSync } from "node:fs";
import { extname, resolve, sep } from "node:path";
import type { Connect, Plugin } from "vite";
import {
  MAP_FIXTURE_STYLE_URL,
  MAP_FIXTURE_URL_PREFIX,
  OPENFREEMAP_STYLE_URL,
} from "./src/components/map/base-map";

/** The committed tile fixture: one tile, its glyphs and sprites. */
export const MAP_FIXTURE_DIR = `${import.meta.dirname}/map-fixture`;

const CONTENT_TYPES: Record<string, string> = {
  ".json": "application/json",
  ".pbf": "application/x-protobuf",
  ".png": "image/png",
};

/**
 * Serves the files of `dir` for GET and HEAD, mounted at a path prefix. A path that leaves `dir`
 * or names no file is 404, a malformed escape 400.
 */
export function createMapFixtureHandler(dir: string): Connect.NextHandleFunction {
  const root = resolve(dir);
  return (req, res, next) => {
    if (req.method !== "GET" && req.method !== "HEAD") {
      next();
      return;
    }
    const pathname = (req.url ?? "/").split(/[?#]/)[0] ?? "/";
    let decoded: string;
    try {
      decoded = decodeURIComponent(pathname);
    } catch {
      res.statusCode = 400;
      res.end();
      return;
    }
    const file = resolve(root, `.${decoded.startsWith("/") ? decoded : `/${decoded}`}`);
    let isFile = false;
    if (file.startsWith(root + sep)) {
      try {
        isFile = statSync(file).isFile();
      } catch {
        isFile = false;
      }
    }
    if (!isFile) {
      res.statusCode = 404;
      res.end();
      return;
    }
    res.statusCode = 200;
    res.setHeader("Content-Type", CONTENT_TYPES[extname(file)] ?? "application/octet-stream");
    res.setHeader("Cache-Control", "no-cache");
    if (req.method === "HEAD") {
      res.end();
      return;
    }
    createReadStream(file)
      .on("error", () => {
        if (!res.headersSent) res.statusCode = 500;
        res.end();
      })
      .pipe(res);
  };
}

/** Vite plugin for the dev servers: the fixture under `/map-fixture`, before Vite's base check. */
export function mapFixturePlugin(): Plugin {
  return {
    name: "padvinder-map-fixture",
    apply: "serve",
    configureServer(server) {
      server.middlewares.use(
        MAP_FIXTURE_URL_PREFIX.replace(/\/$/, ""),
        createMapFixtureHandler(MAP_FIXTURE_DIR),
      );
    },
  };
}

/** The base map style for an app: a build always uses OpenFreeMap, never the fixture. */
export function mapStyleUrlFor({
  command,
  mapStyle,
}: {
  command: "serve" | "build";
  mapStyle: string | undefined;
}): string {
  if (command === "build") return OPENFREEMAP_STYLE_URL;
  if (mapStyle === "fixture") return MAP_FIXTURE_STYLE_URL;
  if (mapStyle === undefined || mapStyle === "" || mapStyle === "openfreemap") {
    return OPENFREEMAP_STYLE_URL;
  }
  throw new Error(`MAP_STYLE must be fixture or openfreemap, not "${mapStyle}".`);
}
