import { afterEach, beforeEach, expect, test, vi } from "vitest";
import {
  closeMonitoring,
  flushMonitoring,
  setMonitoringUser,
  startServerMonitoring,
} from "./server";
import { startProcessMetrics } from "./process-metrics";
import { createTestTransport } from "./testing";

const settings = {
  dsn: undefined,
  browserDsn: undefined,
  environment: "staging",
  release: "abc",
} as const;

const stops: Array<() => void> = [];

function start(service: "api" | "worker" = "api") {
  const t = createTestTransport();
  startServerMonitoring({ service, settings, transport: t.transport });
  return t;
}

function begin(options: Parameters<typeof startProcessMetrics>[0]) {
  const stop = startProcessMetrics(options);
  stops.push(stop);
  return stop;
}

beforeEach(() => {
  // Only the sampler's clocks: Sentry's flush needs real timeouts.
  vi.useFakeTimers({ toFake: ["setInterval", "clearInterval", "performance"] });
});

afterEach(async () => {
  stops.splice(0).forEach((stop) => stop());
  vi.useRealTimers();
  await closeMonitoring();
});

test("sends the gauges every interval with only the service attribute", async () => {
  const t = start();
  begin({
    service: "api",
    sseConnections: () => 3,
    pool: { totalCount: 4, idleCount: 1, waitingCount: 0 },
    intervalMs: 1000,
  });
  await vi.advanceTimersByTimeAsync(1000);
  await flushMonitoring();
  const byName = new Map(t.metrics().map((metric) => [metric.name, metric]));
  expect([...byName.keys()].sort()).toEqual([
    "db.pool.idle",
    "db.pool.total",
    "db.pool.waiting",
    "process.cpu.utilization",
    "process.event_loop.delay_p99",
    "process.memory.heap_used",
    "process.memory.rss",
    "sse.connections",
  ]);
  expect(byName.get("sse.connections")).toMatchObject({ type: "gauge", value: 3, unit: "none" });
  expect(byName.get("db.pool.total")).toMatchObject({ value: 4, unit: "none" });
  expect(byName.get("db.pool.idle")?.value).toBe(1);
  expect(byName.get("db.pool.waiting")?.value).toBe(0);
  expect(byName.get("process.memory.rss")?.unit).toBe("byte");
  expect(byName.get("process.memory.heap_used")?.unit).toBe("byte");
  expect(byName.get("process.cpu.utilization")?.unit).toBe("ratio");
  expect(byName.get("process.event_loop.delay_p99")?.unit).toBe("millisecond");
  for (const metric of byName.values()) {
    expect(metric.attributes?.service).toEqual({ value: "api", type: "string" });
    // The SDK adds `sentry.*` fields and `server.address`, which is `serverName`: the service.
    const custom = Object.keys(metric.attributes ?? {}).filter(
      (key) => !key.startsWith("sentry.") && key !== "server.address",
    );
    expect(custom).toEqual(["service"]);
    expect(metric.attributes?.["server.address"]).toEqual({ value: "api", type: "string" });
  }
});

test("reads the pool counts at each sample", async () => {
  const t = start();
  const pool = { totalCount: 1, idleCount: 1, waitingCount: 0 };
  begin({ service: "api", pool, intervalMs: 1000 });
  await vi.advanceTimersByTimeAsync(1000);
  pool.totalCount = 9;
  await vi.advanceTimersByTimeAsync(1000);
  await flushMonitoring();
  const totals = t.metrics().filter((metric) => metric.name === "db.pool.total");
  expect(totals.map((metric) => metric.value)).toEqual([1, 9]);
});

test("the first CPU value is the ratio since the start, not since the process began", async () => {
  const t = start();
  const cpuUsage = vi.spyOn(process, "cpuUsage");
  cpuUsage.mockReturnValueOnce({ user: 50_000_000, system: 10_000_000 });
  begin({ service: "worker", intervalMs: 1000 });
  // 100 ms of CPU in the 1000 ms interval, on top of a cumulative 60 s.
  cpuUsage.mockReturnValue({ user: 50_070_000, system: 10_030_000 });
  await vi.advanceTimersByTimeAsync(1000);
  await flushMonitoring();
  cpuUsage.mockRestore();
  const cpu = t.metrics().find((metric) => metric.name === "process.cpu.utilization");
  expect(cpu?.value).toBeCloseTo(0.1, 5);
});

test("a sample that throws is skipped and the next interval still sends", async () => {
  const t = start();
  let calls = 0;
  begin({
    service: "api",
    sseConnections: () => {
      calls += 1;
      if (calls === 1) throw new Error("boom");
      return 5;
    },
    intervalMs: 1000,
  });
  await vi.advanceTimersByTimeAsync(1000);
  await vi.advanceTimersByTimeAsync(1000);
  await flushMonitoring();
  const sse = t.metrics().filter((metric) => metric.name === "sse.connections");
  expect(sse.map((metric) => metric.value)).toEqual([5]);
  const cpu = t.metrics().filter((metric) => metric.name === "process.cpu.utilization");
  expect(cpu).toHaveLength(2);
});

test("no user attribute even when a user is set", async () => {
  const t = start();
  setMonitoringUser("u-1");
  begin({ service: "api", intervalMs: 1000 });
  await vi.advanceTimersByTimeAsync(1000);
  await flushMonitoring();
  expect(t.metrics().length).toBeGreaterThan(0);
  for (const metric of t.metrics()) {
    expect(Object.keys(metric.attributes ?? {}).filter((key) => key.startsWith("user."))).toEqual(
      [],
    );
  }
});

test("the worker without sse or pool sends only the process gauges", async () => {
  const t = start("worker");
  begin({ service: "worker", intervalMs: 1000 });
  await vi.advanceTimersByTimeAsync(1000);
  await flushMonitoring();
  const names = t.metrics().map((metric) => metric.name);
  expect(names).toContain("process.memory.rss");
  expect(names).not.toContain("sse.connections");
  expect(names.filter((name) => name.startsWith("db.pool."))).toEqual([]);
});

test("stop ends sampling and is safe twice", async () => {
  const t = start();
  const stop = begin({ service: "api", intervalMs: 1000 });
  await vi.advanceTimersByTimeAsync(1000);
  await flushMonitoring();
  const before = t.metrics().length;
  stop();
  stop();
  await vi.advanceTimersByTimeAsync(5000);
  await flushMonitoring();
  expect(t.metrics()).toHaveLength(before);
});

test("does nothing while Sentry is off", () => {
  const stop = startProcessMetrics({ service: "api" });
  expect(vi.getTimerCount()).toBe(0);
  stop();
  stop();
});
