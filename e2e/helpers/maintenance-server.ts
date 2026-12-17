import { execFileSync, spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { maintenanceFiles } from "../../infra/alwaysdata/src/maintenance-files.ts";

// Apache 2.4 as on Alwaysdata. The stock configuration with mod_rewrite loaded and .htaccess
// files allowed in the document root, so the site's own .htaccess decides every answer.
const IMAGE = "httpd:2.4-alpine";
const CONFIGURE = [
  "sed -i",
  "-e 's|^#LoadModule rewrite_module|LoadModule rewrite_module|'",
  "-e 's|^LoadModule headers_module|LoadModule headers_module|'",
  "-e '/<Directory \"\\/usr\\/local\\/apache2\\/htdocs\">/,/<\\/Directory>/ s|AllowOverride None|AllowOverride All|'",
  "/usr/local/apache2/conf/httpd.conf",
  "&& exec httpd-foreground",
].join(" ");

export type MaintenanceServer = { origin: string; stop(): Promise<void> };

/** True when a Docker daemon answers. CI's e2e job runs inside a container without one. */
export function dockerAvailable(): boolean {
  return spawnSync("docker", ["info"], { stdio: "ignore" }).status === 0;
}

/**
 * Serves the files of `maintenanceFiles()` with Apache in a container on a free local port, as
 * the maintenance site on Alwaysdata. The files are copied in, so no folder of the host is shared.
 */
export async function startMaintenanceServer(): Promise<MaintenanceServer> {
  const folder = await mkdtemp(join(tmpdir(), "padvinder-maintenance-"));
  const name = `padvinder-maintenance-${randomBytes(4).toString("hex")}`;
  const docker = (...args: string[]) =>
    execFileSync("docker", args, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
  try {
    for (const file of await maintenanceFiles()) {
      await writeFile(join(folder, file.name), file.content, { mode: 0o644 });
    }
    docker("create", "--name", name, "-p", "127.0.0.1::80", IMAGE, "sh", "-c", CONFIGURE);
    docker("cp", `${folder}/.`, `${name}:/usr/local/apache2/htdocs/`);
    docker("start", name);
    const port = docker("port", name, "80/tcp").split("\n")[0]?.split(":").pop();
    if (!port) throw new Error("The maintenance container published no port.");
    const origin = `http://127.0.0.1:${port}`;
    await waitUntilAnswering(origin);
    return {
      origin,
      async stop() {
        spawnSync("docker", ["rm", "-f", name], { stdio: "ignore" });
        await rm(folder, { recursive: true, force: true });
      },
    };
  } catch (error) {
    spawnSync("docker", ["rm", "-f", name], { stdio: "ignore" });
    await rm(folder, { recursive: true, force: true });
    throw error;
  }
}

async function waitUntilAnswering(origin: string): Promise<void> {
  const deadline = Date.now() + 15_000;
  for (;;) {
    try {
      await fetch(`${origin}/`);
      return;
    } catch (error) {
      if (Date.now() > deadline) throw error;
      await new Promise((resolve) => setTimeout(resolve, 200));
    }
  }
}
