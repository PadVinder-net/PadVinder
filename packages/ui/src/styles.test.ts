import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const repositoryRoot = join(import.meta.dirname, "../../..");
const sourceDirectories = ["packages/ui/src", "apps/mobile/src", "apps/portal/src"].map(
  (directory) => join(repositoryRoot, directory),
);

const themeColorClass =
  /\b(?:bg|text|border|ring-offset|ring|outline|fill|stroke|divide|placeholder|caret|decoration|from|via|to)-((?:background|foreground|card|popover|primary|secondary|muted|accent|destructive|border|input|ring|sidebar|chart)(?:-[a-z0-9]+)*)(?:\/\d+)?\b/g;

function sourceFiles(directory: string): string[] {
  return readdirSync(directory, { recursive: true, encoding: "utf8" })
    .filter((path) => /\.tsx?$/.test(path) && !/\.test\.tsx?$/.test(path))
    .map((path) => join(directory, path));
}

describe("styles.css", () => {
  // A Tailwind color class without its `--color-*` theme variable makes no CSS at all, so the
  // element silently gets no color: a menu without `--color-popover` had a transparent background.
  it("defines a theme color for every theme color class in the apps and packages/ui", () => {
    const styles = readFileSync(join(import.meta.dirname, "styles.css"), "utf8");
    const used = new Set<string>();
    for (const file of sourceDirectories.flatMap(sourceFiles)) {
      for (const match of readFileSync(file, "utf8").matchAll(themeColorClass)) {
        used.add(match[1]!);
      }
    }

    expect(used).toContain("popover");
    const missing = [...used].filter((color) => !styles.includes(`--color-${color}:`));
    expect(missing).toEqual([]);
  });
});
