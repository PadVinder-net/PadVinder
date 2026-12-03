import { afterAll, beforeAll, expect, test } from "vitest";
import { createDb } from "./client";
import { backendPid, currentSetting, ping, terminateBackend } from "./sql";
import {
  createTestDatabase,
  startStallingProxy,
  type StallingProxy,
  type TestDatabase,
} from "./testing";

const pools: { end(): Promise<void> }[] = [];
let t: TestDatabase | undefined;
let proxy: StallingProxy | undefined;
beforeAll(async () => {
  t = await createTestDatabase();
});
afterAll(async () => {
  // Closing the proxy first fails the queries still waiting on it, so the pools can end.
  await proxy?.close();
  await Promise.all(pools.map((pool) => pool.end()));
  await t?.drop();
});

test("does not throw at creation when the server is unreachable", async () => {
  const { pool } = createDb("postgres://nobody:nothing@127.0.0.1:1/none");
  pools.push(pool);
  expect(pool.totalCount).toBe(0);
});

test("applies the default statement timeout and application name", async () => {
  const { db, pool } = createDb(t!.url);
  pools.push(pool);
  expect(await currentSetting(db, "statement_timeout")).toBe("5s");
  expect(await currentSetting(db, "application_name")).toBe("padvinder");
});

test("reports an idle client error to onError and keeps working", async () => {
  const errors: Error[] = [];
  const { db, pool } = createDb(t!.url, { onError: (error) => errors.push(error) });
  pools.push(pool);
  const pid = await backendPid(db);

  const admin = createDb(t!.url);
  pools.push(admin.pool);
  await terminateBackend(admin.db, pid);

  await expect.poll(() => errors.length).toBeGreaterThan(0);
  await expect(ping(db)).resolves.toBeUndefined();
});

test("a query on a hung connection fails shortly after the statement timeout", async () => {
  proxy = await startStallingProxy(t!.url);
  const { db, pool } = createDb(proxy.url, { statementTimeoutMs: 200 });
  pools.push(pool);
  // Open a connection while the proxy still forwards, then let the server go silent.
  await ping(db);
  proxy.stall();
  const started = Date.now();
  // Drizzle wraps the driver's error.
  await expect(ping(db)).rejects.toMatchObject({
    cause: { message: "Query read timeout" },
  });
  expect(Date.now() - started).toBeLessThan(2_000);
});

test("keeps TCP keepalive on and the client timeout off without a statement timeout", () => {
  const withTimeout = createDb("postgres://nobody:nothing@127.0.0.1:1/none");
  const withoutTimeout = createDb("postgres://nobody:nothing@127.0.0.1:1/none", {
    statementTimeoutMs: 0,
  });
  pools.push(withTimeout.pool, withoutTimeout.pool);
  expect(withTimeout.pool.options).toMatchObject({
    keepAlive: true,
    keepAliveInitialDelayMillis: 10_000,
    query_timeout: 6_000,
  });
  expect(withoutTimeout.pool.options.query_timeout).toBeUndefined();
});
