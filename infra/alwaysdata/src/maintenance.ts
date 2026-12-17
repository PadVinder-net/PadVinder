import { matchesIdentity, type AlwaysdataApi, type Resource } from "./api.ts";
import { environmentDirectory, environments, type EnvironmentName } from "./environments.ts";
import { maintenanceFiles } from "./maintenance-files.ts";
import { sameValue } from "./reconcile.ts";
import { shellQuote, type Remote } from "./remote.ts";
import { proxySiteFields, serviceDisabledField, siteIdentity } from "./resources.ts";
import { findServices, restartServices, setServicesEnabled } from "./services.ts";

/**
 * Maintenance mode: the environment's site serves a static folder that answers 503 to
 * everything, and the services are off. Whether it is on is read from the site's type, never
 * stored (`docs/superpowers/specs/2026-12-11-maintenance-mode-design.md`, "The command").
 */

export type MaintenanceOptions = {
  api: AlwaysdataApi;
  remote: Remote;
  env: EnvironmentName;
  account: string;
  log(line: string): void;
  fetch?: typeof fetch;
  /** How long each check retries. Default 180 s. */
  timeoutMs?: number;
  /** Default 5 s. */
  intervalMs?: number;
};

/** The maintenance folder, relative to the account home. */
export const maintenanceDirectory = (env: EnvironmentName) =>
  `${environmentDirectory(env)}/maintenance`;

/**
 * The site's fields while maintenance is on: a static site with the maintenance folder as its
 * root. Proven on staging on 17 December 2026: the site switches in place, the absolute path
 * with a trailing slash.
 */
export function maintenanceSiteFields(
  account: string,
  env: EnvironmentName,
): Record<string, unknown> {
  return { type: "static", path: `/home/${account}/${maintenanceDirectory(env)}/` };
}

/** The site of an environment, found by its first address. */
export async function findSite(api: AlwaysdataApi, env: EnvironmentName): Promise<Resource> {
  const identity = siteIdentity(env);
  const matches = (await api.list("site")).filter((site) => matchesIdentity(site, identity));
  const [site] = matches;
  if (matches.length === 1 && site !== undefined) return site;
  throw new Error(
    `${matches.length === 0 ? `Found no site "${identity.value}".` : `Found ${matches.length} sites "${identity.value}"; expected one.`} Run pnpm infra:provision --environment ${env} to see what differs.`,
  );
}

export const isMaintenanceOn = (site: Resource) => site.type !== "reverse_proxy";

export const inMaintenanceMessage = (env: EnvironmentName, what: string) =>
  `${env} is in maintenance: ${what} would end it. Run pnpm infra:services --environment ${env} --maintenance-off first.`;

/** Throws when the environment is in maintenance; `what` is the command that would end it. */
export async function assertNotInMaintenance(
  api: AlwaysdataApi,
  env: EnvironmentName,
  what: string,
): Promise<void> {
  if (isMaintenanceOn(await findSite(api, env))) throw new Error(inMaintenanceMessage(env, what));
}

/**
 * Sets the site's fields, then reads the site again to check that the API applied them: it
 * may ignore an unknown field without an error. Sends nothing when they already hold.
 */
async function setSiteFields(
  api: AlwaysdataApi,
  env: EnvironmentName,
  fields: Record<string, unknown>,
): Promise<boolean> {
  const site = await findSite(api, env);
  const differs = (resource: Resource) =>
    Object.keys(fields).filter((name) => !sameValue(resource[name], fields[name]));
  if (differs(site).length === 0) return false;
  await api.update("site", site.id, fields);
  const after = await findSite(api, env);
  const [field] = differs(after);
  if (field !== undefined) {
    throw new Error(
      `The API did not apply the site's ${field}: it holds ${JSON.stringify(after[field])} after setting it to ${JSON.stringify(fields[field])}.`,
    );
  }
  return true;
}

/** One request may take at most this long, as in health-check.ts. */
const requestTimeoutMs = 10_000;
const maxAnswerLength = 500;
const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/**
 * Asks `probe` until it gives undefined, or until the timeout. `probe` gives the answer it got
 * when that is not yet the wanted one; when it throws, the request got no answer.
 */
async function waitUntil(
  options: MaintenanceOptions,
  failure: string,
  probe: (attempt: number) => Promise<string | undefined>,
): Promise<void> {
  const timeoutMs = options.timeoutMs ?? 180_000;
  const intervalMs = options.intervalMs ?? 5_000;
  const deadline = Date.now() + timeoutMs;
  let lastAnswer: string | undefined;
  let lastError: string | undefined;
  for (let attempt = 1; ; attempt++) {
    try {
      lastAnswer = await probe(attempt);
      lastError = undefined;
      if (lastAnswer === undefined) return;
    } catch (error) {
      lastError = `no answer: ${error instanceof Error ? error.message : String(error)}`;
    }
    const remaining = deadline - Date.now();
    if (remaining <= 0) {
      throw new Error(
        `${failure} within ${Math.round(timeoutMs / 1000)} s. Last answer: ${lastAnswer ?? "none"}${lastError === undefined ? "" : `. The last request got ${lastError}`}`,
      );
    }
    await sleep(Math.min(intervalMs, remaining));
  }
}

const parseJson = (text: string): Record<string, unknown> | undefined => {
  try {
    const value: unknown = JSON.parse(text);
    return value !== null && typeof value === "object"
      ? (value as Record<string, unknown>)
      : undefined;
  } catch {
    return undefined;
  }
};

/** Polls the public `/api/health` until it answers as maintenance on or off wants. */
function checkPublicAddress(options: MaintenanceOptions, want: "maintenance" | "ok") {
  const doFetch = options.fetch ?? fetch;
  const endpoint = `${environments[options.env].publicOrigin}/api/health`;
  const wanted = want === "maintenance" ? `503 with code "maintenance"` : `200 with status "ok"`;
  return waitUntil(options, `${endpoint} did not answer ${wanted}`, async (attempt) => {
    const response = await doFetch(`${endpoint}?nocache=${Date.now()}x${attempt}`, {
      headers: { Accept: "application/json", "Cache-Control": "no-cache" },
      signal: AbortSignal.timeout(requestTimeoutMs),
    });
    const text = await response.text();
    const body = parseJson(text);
    const done =
      want === "maintenance"
        ? response.status === 503 && body?.code === "maintenance"
        : response.status === 200 && body?.status === "ok";
    return done ? undefined : `HTTP ${response.status}: ${text.slice(0, maxAnswerLength)}`;
  });
}

/**
 * Polls the API service's own address from the server over SSH: during maintenance the
 * public address answers the maintenance page. Proven on staging, 17 December 2026.
 */
function checkServiceOverSsh(options: MaintenanceOptions) {
  const endpoint = `http://services-${options.account}.alwaysdata.net:${environments[options.env].apiPort}/api/health`;
  return waitUntil(
    options,
    `${endpoint}, asked over SSH, did not answer with status "ok"`,
    async () => {
      const { stdout } = await options.remote.exec(
        `curl -fsS --max-time ${requestTimeoutMs / 1000} ${endpoint}`,
      );
      // A chatty login shell may print before the answer, so only the last line counts.
      const last = stdout.trim().split("\n").at(-1) ?? "";
      return parseJson(last)?.status === "ok" ? undefined : last.slice(0, maxAnswerLength);
    },
  );
}

/**
 * Turns maintenance on, in the spec's order: write the folder, switch the site, check the
 * public address, and only then turn the services off. Safe to run again.
 */
export async function turnMaintenanceOn(options: MaintenanceOptions): Promise<void> {
  const { api, remote, env, account, log } = options;
  const directory = maintenanceDirectory(env);
  for (const file of await maintenanceFiles()) {
    await remote.writeFile(`${directory}/${file.name}`, file.content, 0o644);
  }
  // writeFile makes a missing folder 700; the web server may not run as the account user.
  await remote.exec(`chmod 755 -- ${shellQuote(directory)}`);
  log(`Wrote the maintenance page to ${directory}.`);
  const switched = await setSiteFields(api, env, maintenanceSiteFields(account, env));
  log(
    switched
      ? "Switched the site to the maintenance page."
      : "The site already shows the maintenance page.",
  );
  try {
    await checkPublicAddress(options, "maintenance");
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    try {
      await setSiteFields(api, env, proxySiteFields(account, env));
    } catch (switchBackError) {
      const switchBack =
        switchBackError instanceof Error ? switchBackError.message : String(switchBackError);
      throw new Error(
        `${reason} Switching the site back failed too: ${switchBack} The site may still show the maintenance folder: run --maintenance-off.`,
        { cause: error },
      );
    }
    throw new Error(`${reason} The site was switched back to the API; the services still run.`, {
      cause: error,
    });
  }
  log("The public address answers with the maintenance page.");
  const services = await setServicesEnabled(api, env, false);
  log(`Disabled ${String(services.api.annotation)} and ${String(services.worker.annotation)}.`);
}

/**
 * Turns maintenance off, in the spec's order: start the services, wait until the API is
 * healthy, then switch the site back. Leaves the services on, also when they were off before
 * maintenance, and leaves the folder for the next time. When maintenance is already off (the
 * site proxies and both services are on) it only checks.
 */
export async function turnMaintenanceOff(options: MaintenanceOptions): Promise<void> {
  const { api, env, account, log } = options;
  const site = await findSite(api, env);
  const current = await findServices(api, env);
  const running = [current.api, current.worker].every(
    (service) => service[serviceDisabledField] !== true,
  );
  if (isMaintenanceOn(site) || !running) {
    const services = await setServicesEnabled(api, env, true);
    await restartServices(api, services);
    log(
      `Enabled and restarted ${String(services.api.annotation)} and ${String(services.worker.annotation)}.`,
    );
  } else {
    log("Maintenance is already off: only checking.");
  }
  await checkServiceOverSsh(options);
  log("The API is healthy.");
  const switched = await setSiteFields(api, env, proxySiteFields(account, env));
  log(switched ? "Switched the site back to the API." : "The site already proxies to the API.");
  await checkPublicAddress(options, "ok");
  log("The public address answers from the API.");
}
