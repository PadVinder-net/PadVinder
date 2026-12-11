import { expect, test } from "vitest";
import { parseAttribution } from "./attribution";

const OPENFREEMAP =
  '<a href="https://openfreemap.org" target="_blank">OpenFreeMap</a> <a href="https://www.openmaptiles.org/" target="_blank">&copy; OpenMapTiles</a> Data from <a href="https://www.openstreetmap.org/copyright" target="_blank">OpenStreetMap</a>';

test("splits OpenFreeMap's attribution into its text and its links", () => {
  expect(parseAttribution(OPENFREEMAP)).toEqual({
    text: "OpenFreeMap © OpenMapTiles Data from OpenStreetMap",
    links: [
      { label: "OpenFreeMap", href: "https://openfreemap.org" },
      { label: "© OpenMapTiles", href: "https://www.openmaptiles.org/" },
      { label: "OpenStreetMap", href: "https://www.openstreetmap.org/copyright" },
    ],
  });
});

test("keeps only http and https links with a label", () => {
  const parts = parseAttribution(
    '<a href="javascript:alert(1)">x</a> <a href="mailto:a@example.test">mail</a> <a href="https://example.test"> </a> <a href="/relative">rel</a>',
  );
  expect(parts.links).toEqual([]);
  expect(parts.text).toBe("x mail rel");
});

test("runs no script and keeps plain text as it is", () => {
  expect(parseAttribution('© Data <img src=x onerror="throw 1"><script>throw 1</script>')).toEqual({
    text: "© Data throw 1",
    links: [],
  });
});
