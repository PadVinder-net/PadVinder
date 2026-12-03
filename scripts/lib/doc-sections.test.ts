import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import { brokenCitations, findSectionCitations, sectionNames } from "./doc-sections.ts";

const root = new URL("../..", import.meta.url).pathname;

test("finds a citation in a comment wrapped over two lines", () => {
  const text = [
    "/**",
    " * The ID is made when the user taps (AGENTS.md,",
    ' * "Data integrity"); another group gets a new one.',
    " */",
  ].join("\n");
  expect(findSectionCitations("apps/mobile/src/a.ts", text)).toEqual([
    { file: "apps/mobile/src/a.ts", line: 2, document: "AGENTS.md", section: "Data integrity" },
  ]);
});

test("resolves a guide link next to the citing guide, before and after the section", () => {
  const text = [
    'See [AGENTS.md](../../AGENTS.md), "Time", and "Seed data" in [testing.md](testing.md).',
    '(`docs/agents/drains.md`, "Drains")',
  ].join("\n");
  expect(
    findSectionCitations("docs/agents/mail.md", text).map(({ document, section }) => ({
      document,
      section,
    })),
  ).toEqual([
    { document: "AGENTS.md", section: "Time" },
    { document: "docs/agents/drains.md", section: "Drains" },
    { document: "docs/agents/testing.md", section: "Seed data" },
  ]);
});

test("a link's target decides the document", () => {
  const text = 'Cite as [testing.md](docs/agents/testing.md), "Seed data".';
  expect(findSectionCitations("AGENTS.md", text)[0]?.document).toBe("docs/agents/testing.md");
});

test("a section is a heading or the bold lead of a bullet or paragraph", () => {
  const names = sectionNames(
    [
      "## Data integrity",
      "- **Who sees names** (decided)",
      "- **Starting.** Only",
      "**Mail in production and staging.** Alwaysdata",
    ].join("\n"),
  );
  expect([...names]).toEqual([
    "Data integrity",
    "Who sees names",
    "Starting",
    "Mail in production and staging",
  ]);
});

test("every section the code and the agent guides cite exists", () => {
  const files = execFileSync(
    "git",
    [
      "ls-files",
      "--",
      "AGENTS.md",
      "docs/agents",
      "infra/**/README.md",
      ".github",
      "*.ts",
      "*.tsx",
      "*.sh",
    ],
    { cwd: root, encoding: "utf8" },
  )
    .split("\n")
    .filter(
      (file) =>
        file !== "" &&
        !file.includes("/generated/") &&
        !file.endsWith(".test.ts") &&
        // Its examples name sections of made-up places.
        file !== "scripts/lib/doc-sections.ts",
    );
  const citations = files.flatMap((file) =>
    findSectionCitations(file, readFileSync(`${root}${file}`, "utf8")),
  );
  expect(citations.length).toBeGreaterThan(0);
  expect(
    brokenCitations(root, citations).map((c) => `${c.file}:${c.line} ${c.document} "${c.section}"`),
  ).toEqual([]);
});
