import { execFileSync, spawn } from "node:child_process";
import { hostname, networkInterfaces } from "node:os";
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

function mkcertRootFolder(): string | undefined {
  try {
    return execFileSync("mkcert", ["-CAROOT"], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
  } catch {
    return undefined;
  }
}

loadRootEnv();

const env = devHttpsEnv({
  localName: localName(macHostName()),
  addresses: lanAddresses(),
  mobilePort: process.env.MOBILE_PORT,
  portalPort: process.env.PORTAL_PORT,
});

console.log(`Open on your phone: ${env.PUBLIC_ORIGIN}/app/`);
const caRoot = mkcertRootFolder();
if (caRoot) console.log(`Install rootCA.pem from this folder on the phone once: ${caRoot}`);

const child = spawn("pnpm", ["--parallel", "--filter", "./apps/*", "dev"], {
  stdio: "inherit",
  env: { ...process.env, ...env },
});
process.on("SIGTERM", () => child.kill("SIGTERM"));
child.on("exit", (code) => process.exit(code ?? 1));
