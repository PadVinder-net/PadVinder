import { createServer } from "node:net";
import { schemaExists } from "@padvinder/db";
import { createTestDatabase, startStallingProxy, type TestDatabase } from "@padvinder/db/testing";
import { closeMonitoring, flushMonitoring, startServerMonitoring } from "@padvinder/monitoring";
import { createTestTransport } from "@padvinder/monitoring/testing";
import nodemailer from "nodemailer";
import { afterAll, beforeAll, expect, test, vi } from "vitest";
import { testEnv } from "./test-env";
import { createTestLogger } from "@padvinder/logging/testing";
import { startApi } from "./start-api";
import { openEvents } from "./test-open-events";

const quiet = createTestLogger("error");
let t: TestDatabase | undefined;
// A clone, not the template: the hub holds a LISTEN connection, and CREATE DATABASE ... TEMPLATE
// in other test files fails while the template has a connection.
beforeAll(async () => {
  t = await createTestDatabase();
});
afterAll(async () => {
  await t?.drop();
});

async function freePort(): Promise<number> {
  const server = createServer();
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as { port: number };
  await new Promise((resolve) => server.close(resolve));
  return port;
}

test("rejects and cleans up when the port is taken", async () => {
  const blocker = createServer();
  await new Promise<void>((resolve) => blocker.listen(0, "127.0.0.1", resolve));
  const { port } = blocker.address() as { port: number };
  try {
    await expect(
      startApi(
        {
          ...testEnv,
          DATABASE_URL: t!.url,
          API_HOST: "127.0.0.1",
          API_PORT: port,
          LOG_LEVEL: "error",
        },
        quiet.logger,
      ),
    ).rejects.toThrow(/EADDRINUSE/);
    expect(quiet.text()).toContain("API failed to start");
  } finally {
    await new Promise((resolve) => blocker.close(resolve));
  }
});

test("serves requests and stops cleanly", async () => {
  const port = await freePort();
  const api = await startApi(
    {
      ...testEnv,
      DATABASE_URL: t!.url,
      API_HOST: "127.0.0.1",
      API_PORT: port,
      LOG_LEVEL: "error",
    },
    quiet.logger,
  );
  const res = await fetch(`http://127.0.0.1:${port}/api/version`);
  expect(res.status).toBe(200);
  await api.stop();
  await expect(fetch(`http://127.0.0.1:${port}/api/version`)).rejects.toThrow();
});

test("touches no mail queue at boot: pg-boss connects on the first mail", async () => {
  const port = await freePort();
  const api = await startApi(
    {
      ...testEnv,
      DATABASE_URL: t!.url,
      API_HOST: "127.0.0.1",
      API_PORT: port,
      LOG_LEVEL: "error",
    },
    quiet.logger,
  );
  try {
    expect((await fetch(`http://127.0.0.1:${port}/api/version`)).status).toBe(200);
    expect(await schemaExists(t!.db, "pgboss")).toBe(false);
  } finally {
    await api.stop();
  }
});

test("starts while the database is down and reports it in /api/health", async () => {
  const port = await freePort();
  const api = await startApi(
    {
      ...testEnv,
      DATABASE_URL: "postgres://padvinder:padvinder@127.0.0.1:1/none",
      API_HOST: "127.0.0.1",
      API_PORT: port,
      LOG_LEVEL: "error",
    },
    quiet.logger,
  );
  try {
    const res = await fetch(`http://127.0.0.1:${port}/api/health`);
    expect(res.status).toBe(503);
    expect((await res.json()).database.reachable).toBe(false);
  } finally {
    await api.stop();
  }
});

test("listens within 5 s while the database hangs", async () => {
  const proxy = await startStallingProxy(t!.url);
  proxy.stall();
  const port = await freePort();
  const started = Date.now();
  const api = await startApi(
    {
      ...testEnv,
      DATABASE_URL: proxy.url,
      API_HOST: "127.0.0.1",
      API_PORT: port,
      LOG_LEVEL: "error",
    },
    quiet.logger,
  );
  try {
    expect(Date.now() - started).toBeLessThan(5_000);
    expect(api.app.server.listening).toBe(true);
  } finally {
    await api.stop().catch(() => {});
    await proxy.close();
  }
}, 15_000);

test("the API sends sse.connections and db.pool gauges with service api", async () => {
  const sentry = createTestTransport();
  // The API's SMTP mailer without a mail server behind it: the login code is in the subject.
  const sendMail = vi.fn<(message: { to: string; subject: string }) => Promise<void>>();
  sendMail.mockResolvedValue(undefined);
  const port = await freePort();
  const errors = createTestLogger("error");
  const base = `http://127.0.0.1:${port}`;
  const post = (path: string, body: unknown) =>
    fetch(`${base}${path}`, {
      method: "POST",
      headers: { "content-type": "application/json", origin: testEnv.PUBLIC_ORIGIN },
      body: JSON.stringify(body),
    });
  let api: Awaited<ReturnType<typeof startApi>> | undefined;
  let events: Awaited<ReturnType<typeof openEvents>> | undefined;
  try {
    startServerMonitoring({
      service: "api",
      settings: { dsn: undefined, browserDsn: undefined, environment: "development", release: "t" },
      transport: sentry.transport,
    });
    vi.spyOn(nodemailer, "createTransport").mockReturnValue({
      sendMail,
      close: vi.fn(),
    } as never);
    api = await startApi(
      {
        ...testEnv,
        DATABASE_URL: t!.url,
        API_HOST: "127.0.0.1",
        API_PORT: port,
        LOG_LEVEL: "error",
      },
      errors.logger,
      undefined,
      { processMetricsIntervalMs: 50 },
    );
    const email = "metrics-sse@example.test";
    expect(
      (await post("/api/auth/email-otp/send-verification-otp", { email, type: "sign-in" })).status,
    ).toBe(200);
    await expect.poll(() => sendMail.mock.calls.length, { timeout: 10_000 }).toBe(1);
    const code = /^(\d{6}) /.exec(sendMail.mock.calls[0]![0].subject)![1]!;
    const signedIn = await post("/api/auth/sign-in/email-otp", { email, otp: code });
    expect(signedIn.status).toBe(200);
    const cookie = signedIn.headers
      .getSetCookie()
      .map((header) => header.split(";")[0])
      .join("; ");
    events = await openEvents(base, { cookie });
    expect(events.status).toBe(200);

    await expect
      .poll(
        async () => {
          await flushMonitoring();
          return sentry
            .metrics()
            .some((metric) => metric.name === "sse.connections" && metric.value === 1);
        },
        { timeout: 10_000 },
      )
      .toBe(true);
    const names = sentry.metrics().map((metric) => metric.name);
    expect(names).toContain("db.pool.total");
    expect(names).toContain("db.pool.waiting");
    for (const metric of sentry.metrics()) {
      expect(metric.attributes?.service).toEqual({ value: "api", type: "string" });
    }
  } finally {
    events?.close();
    await api?.stop();
    vi.mocked(nodemailer.createTransport).mockRestore();
    await closeMonitoring();
  }
  // Several intervals after stop: nothing logged an error.
  await new Promise((resolve) => setTimeout(resolve, 200));
  expect(errors.text()).toBe("");
}, 30_000);
