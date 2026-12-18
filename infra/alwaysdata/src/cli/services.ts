// Turns the API and worker services of one environment on or off, restarts them, or turns
// maintenance on or off.
// Usage: pnpm infra:services --environment <staging|production>
//          (--enable | --disable | --restart | --maintenance-on | --maintenance-off)
// Reads ALWAYSDATA_ACCOUNT and ALWAYSDATA_API_KEY from the environment; the two maintenance
// actions also SSH_KNOWN_HOSTS_FILE, and DEPLOY_SSH_AGENT_SOCK or DEPLOY_SSH_KEY_FILE. Every printed line
// goes through redactForLog(): secrets are hidden, IP addresses show as <ip> and the account
// name as <account>.
import { parseArgs } from "node:util";
import { createAlwaysdataApi, type AlwaysdataApi } from "../api.ts";
import { loadInfraConfig, type InfraConfig } from "../config.ts";
import { isEnvironmentName, type EnvironmentName } from "../environments.ts";
import { turnMaintenanceOff, turnMaintenanceOn, type MaintenanceOptions } from "../maintenance.ts";
import { redactForLog } from "../redact.ts";
import { createSshRemote, type Remote } from "../remote.ts";
import { findServices, restartServices, setServicesEnabled } from "../services.ts";

const actions = ["enable", "disable", "restart", "maintenance-on", "maintenance-off"] as const;
export type ServicesAction = (typeof actions)[number];
export type ServicesArgs = { environment: EnvironmentName; action: ServicesAction };

export const usage = `Usage: pnpm infra:services --environment <staging|production>
         (--enable | --disable | --restart | --maintenance-on | --maintenance-off)

  --enable           Turn the API and worker services on (staging may be switched off to
                     save memory).
  --disable          Turn them off.
  --restart          Restart them, for example after provisioning wrote a new env file.
  --maintenance-on   Show the maintenance page on the site, then turn the services off.
  --maintenance-off  Turn the services on, wait until the API is healthy, then switch the
                     site back to the API. Leaves the services on.`;

export class UsageError extends Error {
  constructor(problem: string) {
    super(`${problem}\n\n${usage}`);
    this.name = "UsageError";
  }
}

const parseOptions = {
  environment: { type: "string" },
  enable: { type: "boolean", default: false },
  disable: { type: "boolean", default: false },
  restart: { type: "boolean", default: false },
  "maintenance-on": { type: "boolean", default: false },
  "maintenance-off": { type: "boolean", default: false },
} as const;

export function parseServicesArgs(argv: string[]): ServicesArgs {
  let parsed: ReturnType<typeof parseArgs<{ options: typeof parseOptions }>>;
  try {
    parsed = parseArgs({
      args: argv,
      strict: true,
      allowPositionals: false,
      options: parseOptions,
    });
  } catch (error) {
    throw new UsageError(error instanceof Error ? error.message : String(error));
  }
  const { values } = parsed;
  const environment = values.environment;
  if (environment === undefined || !isEnvironmentName(environment)) {
    throw new UsageError("--environment must be staging or production.");
  }
  const chosen = actions.filter((action) => values[action]);
  const [action] = chosen;
  if (chosen.length !== 1 || action === undefined) {
    throw new UsageError(
      "Choose exactly one of --enable, --disable, --restart, --maintenance-on and --maintenance-off.",
    );
  }
  return { environment, action };
}

/** Carries out the action and returns the exit code. Every printed line is redacted. */
export async function runServices(input: {
  args: ServicesArgs;
  config: InfraConfig;
  api: AlwaysdataApi;
  /** Needed only for the maintenance actions. */
  remote?: Remote;
  fetch?: typeof fetch;
  print: (line: string) => void;
  /** Replaced in tests to check quickly. */
  maintenance?: Pick<MaintenanceOptions, "timeoutMs" | "intervalMs">;
}): Promise<number> {
  const { args, config, api } = input;
  const print = (text: string) => input.print(redactForLog(text, [config.apiKey], config.account));
  try {
    const env = args.environment;
    if (args.action === "maintenance-on" || args.action === "maintenance-off") {
      if (input.remote === undefined) throw new Error("The SSH settings are missing");
      const options: MaintenanceOptions = {
        api,
        remote: input.remote,
        env,
        account: config.account,
        log: print,
        fetch: input.fetch,
        ...input.maintenance,
      };
      if (args.action === "maintenance-on") {
        await turnMaintenanceOn(options);
        print(
          `Maintenance is on for ${env}: the site shows the maintenance page and the services are off.`,
        );
      } else {
        await turnMaintenanceOff(options);
        print(`Maintenance is off for ${env}: the services run and the site proxies to the API.`);
      }
    } else if (args.action === "restart") {
      const services = await findServices(api, env);
      await restartServices(api, services);
      print(
        `Restarted ${String(services.api.annotation)} and ${String(services.worker.annotation)}. The restart may finish after this returns: check /api/health.`,
      );
    } else {
      const services = await setServicesEnabled(api, env, args.action === "enable");
      print(
        `${args.action === "enable" ? "Enabled" : "Disabled"} ${String(services.api.annotation)} and ${String(services.worker.annotation)}.`,
      );
    }
    return 0;
  } catch (error) {
    print(`Failed: ${error instanceof Error ? error.message : String(error)}`);
    return 1;
  }
}

async function main(): Promise<number> {
  let args: ServicesArgs;
  try {
    args = parseServicesArgs(process.argv.slice(2));
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    return 2;
  }
  const maintenance = args.action === "maintenance-on" || args.action === "maintenance-off";
  let config: InfraConfig;
  try {
    config = loadInfraConfig(process.env, args.environment, {
      envFileSecrets: false,
      ssh: maintenance,
    });
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    return 1;
  }
  return runServices({
    args,
    config,
    api: createAlwaysdataApi({ apiKey: config.apiKey, account: config.account }),
    remote:
      config.ssh === undefined
        ? undefined
        : createSshRemote({ ...config.ssh, secrets: [config.apiKey] }),
    print: (line) => console.log(line),
  });
}

if (import.meta.main) process.exitCode = await main();
