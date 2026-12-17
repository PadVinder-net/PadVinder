import { afterAll, beforeAll, beforeEach, expect, test } from "vitest";
import { createAlwaysdataApi, type AlwaysdataApi } from "./api.ts";
import {
  assertNotInMaintenance,
  maintenanceDirectory,
  maintenanceSiteFields,
  turnMaintenanceOff,
  turnMaintenanceOn,
  type MaintenanceOptions,
} from "./maintenance.ts";
import type { Remote } from "./remote.ts";
import { proxySiteFields } from "./resources.ts";
import { startFakeAlwaysdata, type FakeAlwaysdata } from "./testing/fake-api.ts";

const account = "acmecorp";
const healthCommand = `curl -fsS --max-time 10 http://services-${account}.alwaysdata.net:8301/api/health`;

let fake: FakeAlwaysdata;
let api: AlwaysdataApi;
let written: { path: string; content: string; mode: number }[];
let execCalls: string[];
let apiHealthy: boolean;
/** What the public address answers; by default it follows the site's type. */
let publicAnswer: (() => Response) | undefined;
/** API writes and remote commands in the order they happened. */
let timeline: string[];

beforeAll(async () => {
  fake = await startFakeAlwaysdata();
  api = createAlwaysdataApi({
    apiKey: "test-key",
    account,
    baseUrl: fake.baseUrl,
    minIntervalMs: 0,
    retryDelayMs: 1,
  });
});
afterAll(() => fake.close());
beforeEach(() => {
  fake.requests.length = 0;
  fake.resources.set("site", [
    { id: 7, ...proxySiteFields(account, "staging") },
    { id: 8, ...proxySiteFields(account, "production") },
  ]);
  fake.resources.set("service", [
    { id: 1, annotation: "padvinder-api (staging)", is_disabled: false },
    { id: 2, annotation: "padvinder-worker (staging)", is_disabled: false },
    { id: 3, annotation: "padvinder-api (production)", is_disabled: false },
  ]);
  written = [];
  execCalls = [];
  apiHealthy = true;
  publicAnswer = undefined;
  timeline = [];
});

const stagingSite = () => fake.resources.get("site")!.find((site) => site.id === 7)!;
const staging = () =>
  fake.resources
    .get("service")!
    .filter((service) => String(service.annotation).endsWith("(staging)"))
    .map((service) => service.is_disabled);

const remote: Remote = {
  async exec(command) {
    execCalls.push(command);
    timeline.push(`exec ${command}`);
    if (command.startsWith("chmod ")) return { stdout: "", stderr: "" };
    if (command.includes("/api/health") && apiHealthy) {
      return {
        stdout: `welcome from a chatty shell\n${JSON.stringify({ status: "ok", commit: "abc" })}\n`,
        stderr: "",
      };
    }
    throw new Error(`Remote command \`${command}\` failed with exit code 7: connection refused`);
  },
  async writeFile(path, content, mode) {
    written.push({ path, content, mode });
    timeline.push(`write ${path}`);
  },
  async upload() {
    throw new Error("maintenance never uploads");
  },
};

const fakeFetch = (async (input: string | URL | Request) => {
  const url = String(input);
  if (!url.startsWith("https://staging.padvinder.net/api/health")) {
    return new Response("wrong address", { status: 404 });
  }
  if (publicAnswer) return publicAnswer();
  return stagingSite().type === "reverse_proxy"
    ? Response.json({ status: "ok" }, { status: 200 })
    : Response.json({ statusCode: 503, code: "maintenance" }, { status: 503 });
}) as typeof fetch;

const recordingApi = (): AlwaysdataApi => ({
  ...api,
  update: async (kind, id, patch) => {
    timeline.push(`update ${kind} ${id}`);
    return api.update(kind, id, patch);
  },
  restartService: async (id) => {
    timeline.push(`restart ${id}`);
    return api.restartService(id);
  },
});

const options = (overrides: Partial<MaintenanceOptions> = {}): MaintenanceOptions => ({
  api: recordingApi(),
  remote,
  env: "staging",
  account,
  log: () => {},
  fetch: fakeFetch,
  timeoutMs: 50,
  intervalMs: 10,
  ...overrides,
});

const failureOf = (promise: Promise<unknown>) =>
  promise.then(
    () => {
      throw new Error("expected it to fail");
    },
    (error: unknown) => error as Error,
  );
const siteFieldsOf = (fields: Record<string, unknown>) =>
  Object.fromEntries(Object.keys(fields).map((name) => [name, stagingSite()[name]]));

test("maintenanceDirectory and maintenanceSiteFields", () => {
  expect(maintenanceDirectory("staging")).toBe("padvinder/staging/maintenance");
  expect(maintenanceSiteFields(account, "production")).toEqual({
    type: "static",
    path: "/home/acmecorp/padvinder/production/maintenance/",
  });
});

test("on writes the folder, switches the site, checks, then disables the services", async () => {
  await turnMaintenanceOn(options());
  expect(written.map((file) => file.path)).toEqual([
    "padvinder/staging/maintenance/index.html",
    "padvinder/staging/maintenance/.htaccess",
    "padvinder/staging/maintenance/maintenance.json",
  ]);
  expect(written.every((file) => file.mode === 0o644)).toBe(true);
  expect(written[2]?.content).toContain('"code": "maintenance"');
  expect(siteFieldsOf(maintenanceSiteFields(account, "staging"))).toEqual(
    maintenanceSiteFields(account, "staging"),
  );
  expect(staging()).toEqual([true, true]);
  expect(timeline).toEqual([
    "write padvinder/staging/maintenance/index.html",
    "write padvinder/staging/maintenance/.htaccess",
    "write padvinder/staging/maintenance/maintenance.json",
    "exec chmod 755 -- 'padvinder/staging/maintenance'",
    "update site 7",
    "update service 1",
    "update service 2",
  ]);
  // Production is untouched.
  expect(fake.resources.get("site")!.find((site) => site.id === 8)?.type).toBe("reverse_proxy");
});

test("public check fails leaves services on", async () => {
  publicAnswer = () => new Response("Bad Gateway", { status: 502 });
  const error = await failureOf(turnMaintenanceOn(options()));
  expect(error.message).toContain("https://staging.padvinder.net/api/health");
  expect(error.message).toContain("HTTP 502");
  expect(error.message).toContain("The site was switched back to the API; the services still run.");
  expect(staging()).toEqual([false, false]);
  expect(siteFieldsOf(proxySiteFields(account, "staging"))).toEqual(
    proxySiteFields(account, "staging"),
  );
});

test("public check fails and switching back fails too", async () => {
  publicAnswer = () => new Response("Bad Gateway", { status: 502 });
  let siteUpdates = 0;
  const failing: AlwaysdataApi = {
    ...api,
    update: async (kind, id, patch) => {
      if (kind === "site" && ++siteUpdates > 1) throw new Error("Alwaysdata is down.");
      return api.update(kind, id, patch);
    },
  };
  const error = await failureOf(turnMaintenanceOn(options({ api: failing })));
  expect(error.message).toContain("HTTP 502");
  expect(error.message).toContain("Alwaysdata is down.");
  expect(error.message).toContain("run --maintenance-off");
  expect(stagingSite().type).toBe("static");
  expect(staging()).toEqual([false, false]);
});

test("on twice", async () => {
  await turnMaintenanceOn(options());
  written = [];
  timeline = [];
  await turnMaintenanceOn(options());
  expect(written).toHaveLength(3);
  // The site is already the maintenance site: no PATCH.
  expect(timeline.filter((step) => step.startsWith("update site"))).toEqual([]);
  expect(stagingSite().type).toBe("static");
  expect(staging()).toEqual([true, true]);
});

test("on stops when the API does not apply the site's type", async () => {
  const ignoring: AlwaysdataApi = {
    ...api,
    update: async (kind, id, patch) => {
      if (kind === "site") return;
      return api.update(kind, id, patch);
    },
  };
  const error = await failureOf(turnMaintenanceOn(options({ api: ignoring })));
  expect(error.message).toMatch(/did not apply the site's type/);
  expect(staging()).toEqual([false, false]);
});

test("off enables, waits for health over SSH, then switches back", async () => {
  await turnMaintenanceOn(options());
  timeline = [];
  await turnMaintenanceOff(options());
  expect(staging()).toEqual([false, false]);
  expect(timeline).toEqual([
    "update service 1",
    "update service 2",
    "restart 1",
    "restart 2",
    `exec ${healthCommand}`,
    "update site 7",
  ]);
  expect(execCalls.filter((command) => command.startsWith("curl"))).toEqual([healthCommand]);
  expect(siteFieldsOf(proxySiteFields(account, "staging"))).toEqual(
    proxySiteFields(account, "staging"),
  );
});

test("unhealthy API keeps the page", async () => {
  await turnMaintenanceOn(options());
  apiHealthy = false;
  const error = await failureOf(turnMaintenanceOff(options()));
  expect(error.message).toContain(`services-${account}.alwaysdata.net:8301/api/health`);
  expect(error.message).toContain("connection refused");
  expect(stagingSite().type).toBe("static");
  expect(execCalls.filter((command) => command.startsWith("curl")).length).toBeGreaterThan(1);
});

test("off when off", async () => {
  await turnMaintenanceOff(options());
  expect(staging()).toEqual([false, false]);
  // Only checks: no service PATCH, no restart, no site PATCH.
  expect(timeline).toEqual([`exec ${healthCommand}`]);
});

test("off with the site proxying but a service off turns the services on", async () => {
  fake.resources.get("service")![0]!.is_disabled = true;
  await turnMaintenanceOff(options());
  expect(staging()).toEqual([false, false]);
  expect(timeline).toEqual([
    "update service 1",
    "update service 2",
    "restart 1",
    "restart 2",
    `exec ${healthCommand}`,
  ]);
});

test("assertNotInMaintenance throws only while on", async () => {
  await expect(assertNotInMaintenance(api, "staging", "a deploy")).resolves.toBeUndefined();
  stagingSite().type = "static";
  await expect(assertNotInMaintenance(api, "staging", "a deploy")).rejects.toThrow(
    "staging is in maintenance: a deploy would end it. Run pnpm infra:services --environment staging --maintenance-off first.",
  );
  await expect(assertNotInMaintenance(api, "production", "a deploy")).resolves.toBeUndefined();
});

test("a missing site is named", async () => {
  fake.resources.set("site", []);
  await expect(assertNotInMaintenance(api, "staging", "a deploy")).rejects.toThrow(
    /Found no site "staging\.padvinder\.net\/"/,
  );
});
