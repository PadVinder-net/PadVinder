import { execFileSync, spawn } from "node:child_process";
import { homedir, hostname, networkInterfaces } from "node:os";
import { join } from "node:path";
import { devHttpsEnv, localName } from "./lib/dev-https-env.ts";
import { loadRootEnv } from "./load-env.ts";

function macHostName(): string {
  if (process.platform === "darwin") {
    try {
      const name = execFileSync("scutil", ["--get", "LocalHostName"], { encoding: "utf8" }).trim();
      if (name) return name;
    } catch {
      // Falls back to the OS host name.
    }
  }
  return hostname();
}

function lanAddresses(): string[] {
  return Object.values(networkInterfaces())
    .flatMap((entries) => entries ?? [])
    .filter((entry) => entry.family === "IPv4" && !entry.internal)
    .map((entry) => entry.address);
}

loadRootEnv();

const env = devHttpsEnv({
  localName: localName(macHostName()),
  addresses: lanAddresses(),
  mobilePort: process.env.MOBILE_PORT,
  portalPort: process.env.PORTAL_PORT,
});

console.log(`Open on your phone: ${env.PUBLIC_ORIGIN}/app/`);
// vite-plugin-mkcert signs with its own CA, which it creates on the first run.
console.log(
  `Install this file on the phone once: ${join(homedir(), ".vite-plugin-mkcert", "rootCA.pem")}`,
);

const child = spawn("pnpm", ["--parallel", "--filter", "./apps/*", "dev"], {
  stdio: "inherit",
  env: { ...process.env, ...env },
});
process.on("SIGTERM", () => child.kill("SIGTERM"));
// The terminal sends Ctrl-C to the child too; wait for it to finish shutting down.
process.on("SIGINT", () => {});
child.on("exit", (code) => process.exit(code ?? 1));
