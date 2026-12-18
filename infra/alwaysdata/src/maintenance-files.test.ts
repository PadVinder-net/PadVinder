import { expect, test } from "vitest";
import { apiErrorSchema } from "../../../packages/contracts/src/errors.ts";
import { maintenanceFiles } from "./maintenance-files.ts";

async function file(name: string) {
  const files = await maintenanceFiles();
  return files.find((f) => f.name === name)!.content;
}

test("the page holds the copy and the inline logo", async () => {
  const html = await file("index.html");
  expect(html).toContain("Momenteel verrichten we onderhoud.");
  expect(html).toContain("De app is zo weer terug.");
  expect(html).toContain("<svg");
  expect(html).not.toContain("{{logo}}");
  expect(html).not.toContain("<?xml");
});

test("the page loads nothing from outside", async () => {
  expect(await file("index.html")).not.toMatch(/\b(src|href)\s*=|url\(/);
});

test("the JSON is a maintenance error", async () => {
  const body = JSON.parse(await file("maintenance.json"));
  expect(apiErrorSchema.parse(body)).toEqual({
    statusCode: 503,
    error: "Service Unavailable",
    message: "PadVinder is in maintenance.",
    code: "maintenance",
  });
});

test("the .htaccess answers 503 with Retry-After", async () => {
  const htaccess = await file(".htaccess");
  expect(htaccess).toContain("R=503");
  expect(htaccess).toContain('Retry-After "300"');
  expect(htaccess).toContain('Cache-Control "no-store"');
});

test("the three files come back by name", async () => {
  const names = (await maintenanceFiles()).map((f) => f.name).toSorted();
  expect(names).toEqual([".htaccess", "index.html", "maintenance.json"]);
});
