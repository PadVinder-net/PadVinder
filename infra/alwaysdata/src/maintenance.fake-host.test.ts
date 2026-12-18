// Turns maintenance on against the fake SSH host: the folder is written by the real SSH
// remote, the site and the services by the fake API.
import { afterAll, beforeAll, expect, test } from "vitest";
import { createAlwaysdataApi } from "./api.ts";
import { maintenanceFiles } from "./maintenance-files.ts";
import { maintenanceSiteFields, turnMaintenanceOn } from "./maintenance.ts";
import { proxySiteFields } from "./resources.ts";
import { startFakeAlwaysdata, type FakeAlwaysdata } from "./testing/fake-api.ts";
import { startFakeHost, type FakeHost } from "./testing/fake-host.ts";

const account = "acmecorp";
const directory = "padvinder/staging/maintenance";

let host: FakeHost;
let fake: FakeAlwaysdata;
const log: string[] = [];

beforeAll(async () => {
  const testDatabaseUrl = process.env.TEST_DATABASE_URL;
  if (!testDatabaseUrl)
    throw new Error("TEST_DATABASE_URL is not set; run ./scripts/setup-workspace.sh");
  host = await startFakeHost({ databaseUrlFromHost: testDatabaseUrl });
  fake = await startFakeAlwaysdata();
  fake.resources.set("site", [{ id: 1, ...proxySiteFields(account, "staging") }]);
  fake.resources.set("service", [
    { id: 2, annotation: "padvinder-api (staging)", is_disabled: false },
    { id: 3, annotation: "padvinder-worker (staging)", is_disabled: false },
  ]);
}, 300_000);

afterAll(async () => {
  await fake?.close();
  await host?.stop();
});

test("maintenance on writes the three files to the host, also over an old folder", async () => {
  await host.exec(`mkdir -p -m 700 ${directory} && echo old > ${directory}/index.html`);
  const api = createAlwaysdataApi({
    apiKey: "test-key",
    account,
    baseUrl: fake.baseUrl,
    minIntervalMs: 0,
    retryDelayMs: 1,
  });
  await turnMaintenanceOn({
    api,
    remote: host.remote,
    env: "staging",
    account,
    log: (line) => log.push(line),
    fetch: (async () => Response.json({ code: "maintenance" }, { status: 503 })) as typeof fetch,
  });

  expect((await host.exec(`stat -c %a ${directory}`)).trim()).toBe("755");
  expect(await host.exec(`ls -A ${directory}`)).toBe(".htaccess\nindex.html\nmaintenance.json\n");
  for (const file of await maintenanceFiles()) {
    expect(await host.exec(`cat ${directory}/${file.name}`)).toBe(file.content);
    expect((await host.exec(`stat -c %a ${directory}/${file.name}`)).trim()).toBe("644");
  }
  expect(fake.resources.get("site")![0]).toMatchObject(maintenanceSiteFields(account, "staging"));
  expect(fake.resources.get("service")!.map((service) => service.is_disabled)).toEqual([
    true,
    true,
  ]);
  expect(log.at(-1)).toBe("Disabled padvinder-api (staging) and padvinder-worker (staging).");
}, 120_000);
