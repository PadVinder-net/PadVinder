import { readFileSync } from "node:fs";
import { dirname, join, normalize } from "node:path";

/** A place where a file names a section of a Markdown document. */
export type SectionCitation = {
  file: string;
  line: number;
  document: string;
  section: string;
};

const DOCUMENT = String.raw`\[?\x60?(?<name>(?:\.\.?/|[\w-]+/)*[\w.-]+\.md)\x60?\]?(?:\((?<target>[^)\s]+\.md)\))?`;
const SECTION = String.raw`"(?<section>[^"\n]{2,80})"`;
const SECTION_AFTER = new RegExp(String.raw`${DOCUMENT},? \(?${SECTION}`, "g");
const SECTION_BEFORE = new RegExp(String.raw`${SECTION} in (?:\x60|\[)?${DOCUMENT}`, "g");

/** Joins a comment or paragraph wrapped over several lines, so a citation reads as one line. */
function unwrap(text: string): { flat: string; lineAt: (index: number) => number } {
  const starts: number[] = [];
  let flat = "";
  for (const part of text.split("\n")) {
    starts.push(flat.length);
    flat += part.replace(/^\s*(?:\*|\/\/|#|-)?\s*/, flat.length === 0 ? "" : " ");
  }
  return {
    flat,
    lineAt: (index) => {
      let found = 0;
      for (const [i, start] of starts.entries()) if (start <= index) found = i;
      return found + 1;
    },
  };
}

/**
 * The sections a file cites: `AGENTS.md, "Data integrity"`, `[testing.md](testing.md), "Seed
 * data"` or `"Release" in [development.md](development.md)`. A link's target is resolved next to
 * the citing file. Without a link, `AGENTS.md` and a path with a folder are resolved from the
 * repository root, a bare file name next to the citing file.
 */
export function findSectionCitations(file: string, text: string): SectionCitation[] {
  const { flat, lineAt } = unwrap(text);
  const found: SectionCitation[] = [];
  for (const match of [...flat.matchAll(SECTION_AFTER), ...flat.matchAll(SECTION_BEFORE)]) {
    const { name = "", target, section = "" } = match.groups ?? {};
    const fromRoot = !target && (name === "AGENTS.md" || /^[\w-]+\//.test(name));
    found.push({
      file,
      line: lineAt(match.index ?? 0),
      document: fromRoot ? name! : normalize(join(dirname(file), target ?? name)),
      section,
    });
  }
  return found;
}

/** The headings of a Markdown document, and the bold lead of a bullet or paragraph (`- **Who sees names**`). */
export function sectionNames(markdown: string): Set<string> {
  const names = new Set<string>();
  for (const line of markdown.split("\n")) {
    const heading = /^#{1,6}\s+(.+?)\s*$/.exec(line);
    if (heading) names.add(heading[1]!);
    const lead = /^\s*(?:-\s+)?\*\*(.+?)[.:]?\*\*/.exec(line);
    if (lead) names.add(lead[1]!);
  }
  return names;
}

/** The citations whose document is a Markdown file of this repository without that section. */
export function brokenCitations(root: string, citations: SectionCitation[]): SectionCitation[] {
  const cache = new Map<string, Set<string> | undefined>();
  const namesOf = (document: string) => {
    if (!cache.has(document)) {
      let names: Set<string> | undefined;
      try {
        names = sectionNames(readFileSync(join(root, document), "utf8"));
      } catch {
        names = undefined;
      }
      cache.set(document, names);
    }
    return cache.get(document);
  };
  return citations.filter((citation) => {
    const names = namesOf(citation.document);
    return names === undefined || !names.has(citation.section);
  });
}
