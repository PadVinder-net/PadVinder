import { monitorEventLoopDelay } from "node:perf_hooks";
import { createLogger } from "@padvinder/logging";
import * as Sentry from "@sentry/node";
import { isMonitoringEnabled } from "./server";

export type PoolCounts = { totalCount: number; idleCount: number; waitingCount: number };

export type ProcessMetricsOptions = {
  service: "api" | "worker";
  /** API only: open SSE streams. */
  sseConnections?: () => number;
  /** Read at every sample, so pass the live pool, not a copy. */
  pool?: PoolCounts;
  /** Default 30_000. */
  intervalMs?: number;
};

const DEFAULT_INTERVAL_MS = 30_000;
const NANOSECONDS_PER_MILLISECOND = 1e6;

/**
 * Starts sending process gauges to Sentry and returns a function that stops them, safe to call
 * twice. Does nothing, and returns a no-op, while Sentry is off. Every gauge has no attribute of
 * its own besides `service`. A sample that throws is skipped with a warning; it never takes the
 * process down.
 */
export function startProcessMetrics(options: ProcessMetricsOptions): () => void {
  if (!isMonitoringEnabled()) return () => {};
  const { service, sseConnections, pool, intervalMs = DEFAULT_INTERVAL_MS } = options;
  const attributes = { service };
  const gauge = (name: string, value: number, unit: string) =>
    Sentry.metrics.gauge(name, value, { unit, attributes });

  const eventLoopDelay = monitorEventLoopDelay({ resolution: 20 });
  eventLoopDelay.enable();
  let previousCpu = process.cpuUsage();
  let previousTime = performance.now();

  const logger = createLogger({ service, level: "warn" });

  const takeSample = () => {
    const memory = process.memoryUsage();
    gauge("process.memory.rss", memory.rss, "byte");
    gauge("process.memory.heap_used", memory.heapUsed, "byte");

    const cpu = process.cpuUsage();
    const now = performance.now();
    const cpuMs = (cpu.user - previousCpu.user + cpu.system - previousCpu.system) / 1000;
    const wallMs = now - previousTime;
    previousCpu = cpu;
    previousTime = now;
    if (wallMs > 0) gauge("process.cpu.utilization", cpuMs / wallMs, "ratio");

    gauge(
      "process.event_loop.delay_p99",
      eventLoopDelay.percentile(99) / NANOSECONDS_PER_MILLISECOND,
      "millisecond",
    );
    eventLoopDelay.reset();

    if (sseConnections) gauge("sse.connections", sseConnections(), "none");
    if (pool) {
      gauge("db.pool.total", pool.totalCount, "none");
      gauge("db.pool.idle", pool.idleCount, "none");
      gauge("db.pool.waiting", pool.waitingCount, "none");
    }
  };

  // A skipped sample leaves the CPU and histogram baselines where they were (or already advanced
  // together with their reads), so the next sample is still a correct ratio over a longer window.
  const sample = () => {
    try {
      takeSample();
    } catch (err) {
      logger.warn({ err }, "Skipped a process metrics sample");
    }
  };

  const timer = setInterval(sample, intervalMs);
  timer.unref();
  let stopped = false;
  return () => {
    if (stopped) return;
    stopped = true;
    clearInterval(timer);
    eventLoopDelay.disable();
  };
}
