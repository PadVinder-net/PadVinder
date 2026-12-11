// The load test against staging (docs/superpowers/specs/2026-12-11-load-test-design.md, "3. The
// load script"); how to run it: "Load test" in infra/alwaysdata/README.md.
// Usage: pnpm infra:load-test --environment staging [options]
// Reads ALWAYSDATA_ACCOUNT, ALWAYSDATA_API_KEY, SSH_KNOWN_HOSTS_FILE, and DEPLOY_SSH_AGENT_SOCK
// or DEPLOY_SSH_KEY_FILE from the environment, as pnpm infra:deploy does.
import { setTimeout as sleep } from "node:timers/promises";
import { loadInfraConfig } from "@padvinder/infra-alwaysdata/config";
import { environments } from "@padvinder/infra-alwaysdata/environments";
import { createSshRemote } from "@padvinder/infra-alwaysdata/remote";
import { parseLoadTestArgs, type LoadTestArgs } from "./args.ts";
import { runLoadTestToExitCode } from "./run.ts";

async function main(): Promise<number> {
  let args: LoadTestArgs;
  try {
    args = parseLoadTestArgs(process.argv.slice(2));
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    return 2;
  }
  const config = (() => {
    try {
      return loadInfraConfig(process.env, args.environment, { envFileSecrets: false, ssh: true });
    } catch (error) {
      console.error(error instanceof Error ? error.message : String(error));
      return undefined;
    }
  })();
  if (config?.ssh === undefined) {
    if (config !== undefined) console.error("The SSH settings are missing");
    return 1;
  }
  return runLoadTestToExitCode(args, {
    remote: createSshRemote({ ...config.ssh, secrets: [config.apiKey] }),
    publicOrigin: environments[args.environment].publicOrigin,
    now: () => new Date(),
    sleep: (ms) => sleep(ms),
    log: (line) => console.log(line),
  });
}

// Exits explicitly: a sleep cut short by Ctrl-C would otherwise keep the process alive.
if (import.meta.main) process.exit(await main());
