import { readFile } from "node:fs/promises";
import { join } from "node:path";

export type MaintenanceFile = {
  name: "index.html" | ".htaccess" | "maintenance.json";
  content: string;
};

const templates = join(import.meta.dirname, "..", "maintenance");
const logoPath = join(
  import.meta.dirname,
  "..",
  "..",
  "..",
  "packages",
  "ui",
  "assets",
  "icon.svg",
);

/** The files of the maintenance site, with the app icon inlined in the page. */
export async function maintenanceFiles(): Promise<MaintenanceFile[]> {
  const logo = (await readFile(logoPath, "utf8")).replace(/^<\?xml[^>]*\?>\s*/, "").trim();
  const html = (await readFile(join(templates, "index.html"), "utf8")).replace(
    "{{logo}}",
    () => logo,
  );
  return [
    { name: "index.html", content: html },
    { name: ".htaccess", content: await readFile(join(templates, ".htaccess"), "utf8") },
    {
      name: "maintenance.json",
      content: await readFile(join(templates, "maintenance.json"), "utf8"),
    },
  ];
}
