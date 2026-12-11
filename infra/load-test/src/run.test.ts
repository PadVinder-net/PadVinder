import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createServer, type AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { signSessionCookie } from "@padvinder/api/auth/sign-session-cookie";
import { createTestApp, type TestApp } from "@padvinder/api/testing/login";
import { createLoadTestData, removeLoadTestData } from "@padvinder/db";
import type { Remote } from "@padvinder/infra-alwaysdata/remote";
import { afterAll, afterEach, beforeAll, expect, test } from "vitest";
import { parseLoadTestArgs } from "./args.ts";
import { runLoadTest, runLoadTestToExitCode, type LoadTestDeps } from "./run.ts";

const AUTH_SECRET = "load-test-secret-load-test-secret-1234";
const SETUP_COMMAND =
  "cd -- padvinder/staging/current && NODEJS_VERSION=24 node --env-file=release.env --env-file=../../.env api/dist/admin.js load-test-setup --users 2";
const TEARDOWN_COMMAND =
  "cd -- padvinder/staging/current && NODEJS_VERSION=24 node --env-file=release.env --env-file=../../.env api/dist/admin.js load-test-teardown";
const REFUSAL =
  "load-test-setup: LoadTest data or loadtest-*@example.test accounts exist. Run load-test-teardown first; remove by hand an account that is a member elsewhere.";

let ctx: TestApp;
let origin = "";
const outDirectories: string[] = [];

async function freePort(): Promise<number> {
  const server = createServer();
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  await new Promise((resolve) => server.close(resolve));
  return port;
}

beforeAll(async () => {
  const port = await freePort();
  origin = `http://127.0.0.1:${port}`;
  ctx = await createTestApp({ AUTH_SECRET, PUBLIC_ORIGIN: origin, ALLOWED_ORIGINS: [origin] });
  await ctx.app.listen({ port, host: "127.0.0.1" });
});

afterEach(async () => {
  await removeLoadTestData(ctx.t.db);
});

afterAll(async () => {
  ctx?.app.server.closeAllConnections();
  await ctx?.close();
  for (const directory of outDirectories) rmSync(directory, { recursive: true, force: true });
});

/** A `Remote` that runs setup and teardown against the test app's database, as admin.js would. */
function fakeRemote(options: { refuseSetup?: boolean } = {}) {
  const commands: string[] = [];
  const remote: Remote = {
    async exec(command) {
      commands.push(command);
      if (command.endsWith("load-test-teardown")) {
        const { changed } = await removeLoadTestData(ctx.t.db);
        return { stdout: changed ? "changed\n" : "unchanged\n", stderr: "" };
      }
      if (options.refuseSetup) {
        throw new Error(`Remote command \`${command}\` failed with exit code 1: ${REFUSAL}`);
      }
      const users = Number(/--users (\d+)/.exec(command)?.[1]);
      const data = await createLoadTestData(ctx.t.db, { users, now: new Date() });
      const stdout = JSON.stringify({
        organizationId: data.organizationId,
        transects: data.transects,
        users: data.users.map(({ userId, sessionToken }) => {
          const cookie = signSessionCookie({
            token: sessionToken,
            secret: AUTH_SECRET,
            secure: false,
          });
          return { userId, cookie: `${cookie.name}=${cookie.value}` };
        }),
      });
      return { stdout: `${stdout}\n`, stderr: "" };
    },
    writeFile: () => Promise.reject(new Error("not used")),
    upload: () => Promise.reject(new Error("not used")),
  };
  return { remote, commands };
}

function smallRun() {
  const out = mkdtempSync(join(tmpdir(), "padvinder-load-test-run-"));
  outDirectories.push(out);
  const args = parseLoadTestArgs([
    "--environment",
    "staging",
    "--users",
    "2",
    "--steps",
    "2",
    "--check-interval-s",
    "1",
    "--step-minutes",
    "1",
    "--out",
    out,
  ]);
  return { args, out };
}

/** Makes the 3-minute phases last 1 second. */
const shortSleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms / 180));

function deps(remote: Remote, overrides: Partial<LoadTestDeps> = {}) {
  const lines: string[] = [];
  const all: LoadTestDeps = {
    remote,
    publicOrigin: origin,
    now: () => new Date(),
    sleep: shortSleep,
    log: (line) => lines.push(line),
    ...overrides,
  };
  return { deps: all, lines };
}

test("runs setup, the phases in order, verification and teardown, and writes result.json and result.md", async () => {
  const { remote, commands } = fakeRemote();
  const { args, out } = smallRun();
  const { deps: runDeps, lines } = deps(remote);

  const { pass } = await runLoadTest(args, runDeps);

  expect(commands).toEqual([SETUP_COMMAND, TEARDOWN_COMMAND]);
  const json = readFileSync(join(out, "result.json"), "utf8");
  const markdown = readFileSync(join(out, "result.md"), "utf8");
  const result = JSON.parse(json);
  expect(result.verdict.reasons).toEqual([]);
  expect(pass).toBe(true);
  expect(result.phases.map((window: { phase: string }) => window.phase)).toEqual([
    "0 baseline",
    "1 ramp 2 users",
    "2 evening start",
    "3 rounds",
    "4 cool-down",
  ]);
  for (const window of result.phases) {
    expect(Date.parse(window.endedAt)).toBeGreaterThanOrEqual(Date.parse(window.startedAt));
    expect(window.startedAt).toMatch(/Z$/);
  }
  expect(result.checks).toMatchObject({ sent: 24, stored: 24, lost: 0, doubled: 0 });
  expect(result.endpoints["POST /api/rounds"].count).toBe(2);
  expect(result.endpoints["POST /api/rounds/{roundId}/stop"].count).toBe(2);
  expect(markdown).toContain("0 baseline");
  expect(markdown).toContain("RAM per open app");
  for (const text of [json, markdown, ...lines]) {
    expect(text).not.toContain("session_token");
    expect(text).not.toContain("@example.test");
    expect(text).not.toContain("longitude");
  }
  expect(lines.some((line) => line.includes("Teardown: changed"))).toBe(true);
});

test("teardown runs when a phase throws", async () => {
  const { remote, commands } = fakeRemote();
  const { args } = smallRun();
  const { deps: runDeps } = deps(remote, {
    sleep: () => Promise.reject(new Error("the clock broke")),
  });

  await expect(runLoadTest(args, runDeps)).rejects.toThrow("the clock broke");

  expect(commands).toEqual([SETUP_COMMAND, TEARDOWN_COMMAND]);
});

test("teardown runs on SIGINT", async () => {
  const { remote, commands } = fakeRemote();
  const { args } = smallRun();
  const listeners = process.listenerCount("SIGINT");
  let sleeps = 0;
  const { deps: runDeps } = deps(remote, {
    sleep: (ms) => {
      // The second sleep is the ramp step: the users have the app open.
      if (++sleeps === 2) process.emit("SIGINT");
      return shortSleep(ms);
    },
  });

  const code = await runLoadTestToExitCode(args, runDeps);

  expect(code).not.toBe(0);
  expect(commands).toEqual([SETUP_COMMAND, TEARDOWN_COMMAND]);
  expect(process.listenerCount("SIGINT")).toBe(listeners);
});

test("a setup that says LoadTest exists stops before any phase and tells to run teardown", async () => {
  const { remote, commands } = fakeRemote({ refuseSetup: true });
  const { args, out } = smallRun();
  let sleeps = 0;
  const { deps: runDeps, lines } = deps(remote, {
    sleep: (ms) => {
      sleeps++;
      return shortSleep(ms);
    },
  });

  const code = await runLoadTestToExitCode(args, runDeps);

  expect(code).toBe(1);
  expect(commands).toEqual([SETUP_COMMAND]);
  expect(sleeps).toBe(0);
  expect(lines).toContain(REFUSAL);
  expect(() => readFileSync(join(out, "result.json"))).toThrow();
});
