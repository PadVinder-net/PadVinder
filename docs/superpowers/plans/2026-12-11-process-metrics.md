# Process metrics in Sentry Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** API and worker send gauges of memory, CPU, event-loop delay, SSE connections and the database pool to Sentry every 30 seconds, in every environment. This is pull request 1 of the load test (#93).

**Architecture:** A sampler in `packages/monitoring` reads `process.memoryUsage()`, `process.cpuUsage()`, `perf_hooks.monitorEventLoopDelay` and optional sources (SSE count, `pg.Pool` counts), and calls `Sentry.metrics.gauge`. `startApi` and `startWorker` start it after they open their pool, and stop it in their `stop()`. It does nothing while Sentry is off.

**Tech Stack:** `@sentry/node` 11.21.0. Metrics are on by default in this version (no option needed) and travel as envelope items of type `trace_metric`. Vitest.

**Spec:** `docs/superpowers/specs/2026-12-11-load-test-design.md`, section "1. Process metrics in Sentry (permanent)".

## Global Constraints

- Interval: 30 seconds. The timer is `unref()`ed, so it never keeps a process alive.
- Metric names and units, exactly:
  - `process.memory.rss` (byte)
  - `process.memory.heap_used` (byte)
  - `process.cpu.utilization` (ratio, 0–1: user + system CPU time ÷ wall time since the previous sample)
  - `process.event_loop.delay_p99` (millisecond)
  - `sse.connections` (none; API only)
  - `db.pool.total`, `db.pool.idle`, `db.pool.waiting` (none)
- The only attribute a gauge carries is `service`: `api` or `worker`. Environment and release come from the existing `Sentry.init`. Metrics carry no user attribute (`user.id`, `user.email`, `user.name`).
- No sampler while Sentry is off (no `SENTRY_DSN`). No sampler in the one-off backup process (`apps/worker/src/backup.ts`).
- Comments and docs follow `AGENTS.md`, "Comments and documentation". `pnpm check` passes before finishing.

## Review Focus

- **The first sample after start.** The CPU baseline is the start time, so the first value is a real ratio, not a cumulative total since the process began. Task 1 tests that the first value is a ratio.
- **A request's user leaking into a gauge.** `setMonitoringUser` sets `user.id` on the isolation scope, and metric capture copies user fields from the scope. Task 1 strips `user.*` in `beforeSendMetric` and tests it with a user set.
- **Stopping twice, or stopping while Sentry is off.** `stop()` is called from shutdown paths that may run twice. Task 1 tests that a second stop is harmless.
- **A long event-loop stall** between two samples. The p99 covers the window since the previous sample, because the histogram is reset after each sample. Task 1 tests the reset.
- **Shutdown order.** The sampler stops before `pool.end()`, so a sample never reads a closed pool. Task 2 places the stop accordingly.

---

### Task 1: The sampler in `packages/monitoring`

**Files:**

- Create: `packages/monitoring/src/process-metrics.ts`
- Create: `packages/monitoring/src/process-metrics.test.ts`
- Modify: `packages/monitoring/src/server.ts`: add `beforeSendMetric` to `Sentry.init`
- Modify: `packages/monitoring/src/index.ts`: export the new function and types
- Modify: `packages/monitoring/src/testing.ts`: `createTestTransport()` also returns `metrics(): SerializedMetric[]`, the `trace_metric` items (reuse `itemsOfType` from `fake-sentry.ts`, extending it if it filters by event type only)

**Interfaces:**

- Produces:

  ```ts
  export type PoolCounts = { totalCount: number; idleCount: number; waitingCount: number };
  export type ProcessMetricsOptions = {
    service: "api" | "worker";
    /** API only: open SSE streams. */
    sseConnections?: () => number;
    pool?: PoolCounts;
    /** Default 30_000. */
    intervalMs?: number;
  };
  /** Starts sampling when Sentry is on; returns a stop function that is safe to call twice. */
  export function startProcessMetrics(options: ProcessMetricsOptions): () => void;
  /** One sample now, for tests: the same gauges the timer sends. */
  export function sampleProcessMetrics(state: ProcessMetricsState): void; // internal; export only if the tests need it
  ```

- [ ] **Step 1: Write the failing tests** in `process-metrics.test.ts`. Use `createTestTransport` with `startServerMonitoring({ service: "api", settings, transport })`, `vi.useFakeTimers()` and `flushMonitoring()`:
  - `"sends the gauges every interval with only the service attribute"`: start with `sseConnections: () => 3` and `pool: { totalCount: 4, idleCount: 1, waitingCount: 0 }` and `intervalMs: 1000`, advance 1000 ms, flush. Expect the 8 names of Global Constraints, `sse.connections` with value 3, `db.pool.total` with value 4, units as listed, and the attribute `service` equal to `api`.
  - `"the first CPU value is a ratio between 0 and 1"`.
  - `"no user attribute even when a user is set"`: `setMonitoringUser("u-1")`, then sample. Expect no attribute key starting with `user.` in any metric.
  - `"the worker without sse or pool sends only the process gauges"`: start with `service: "worker"` and no sources. Expect no `sse.connections` and no `db.pool.*`.
  - `"stop ends sampling and is safe twice"`: after `stop(); stop();` and advancing 5 intervals, expect no new metric.
  - `"does nothing while Sentry is off"`: with no `startServerMonitoring` call, `startProcessMetrics` returns a function, and no timer is pending (`vi.getTimerCount()` is 0).

- [ ] **Step 2: Run** `pnpm vitest run packages/monitoring/src/process-metrics.test.ts`. Expected: FAIL, because `startProcessMetrics` is not defined.

- [ ] **Step 3: Implement `startProcessMetrics` in `process-metrics.ts`.**
  - Check whether Sentry is on with the module's `enabled` flag; expose it from `server.ts` as `isMonitoringEnabled(): boolean`.
  - Keep the previous `process.cpuUsage()` and `performance.now()`; the ratio is (Δuser + Δsystem µs ÷ 1000) ÷ Δwall ms.
  - Use `monitorEventLoopDelay({ resolution: 20 })`: enable it at start, read `percentile(99) / 1e6` ms, `reset()` after each sample, and `disable()` on stop.
  - Use `setInterval(...).unref()`.
  - In `server.ts`, add `beforeSendMetric` that returns the metric with every `user.*` attribute removed.

- [ ] **Step 4: Run** the same command. Expected: PASS. Then run `pnpm vitest run packages/monitoring`. Expected: PASS, with the existing "no Sentry logs" test still passing.

- [ ] **Step 5: Commit** with the message "Send process metrics to Sentry from a sampler".

### Task 2: Start the sampler in the API and the worker, and document it

**Files:**

- Modify: `apps/api/src/start-api.ts`. After `startNotificationHub`, call `startProcessMetrics({ service: "api", sseConnections: () => notifications.listenerCount(liveEventsChannel), pool })`. Call its stop first in `stop()`, before `app.close()`.
- Modify: `apps/worker/src/start-worker.ts`. Call `startProcessMetrics({ service: "worker", pool })` after `createDb`. Call its stop first in `stop()`.
- Test: `apps/api/src/start-api.test.ts` and `apps/worker/src/start-worker.test.ts` (or the nearest existing test of `startWorker`)
- Modify: `docs/agents/monitoring.md`: a new section "Process metrics" with the table of names, units, interval and the `service` attribute, the reason (capacity, alerts in the season), and "no user attribute".
- Modify: `AGENTS.md`, the Sentry row of "Backend and hosting": "no Sentry Logs, Replay or AI features" becomes "process metrics only (see [monitoring.md](docs/agents/monitoring.md)); no Sentry Logs, Replay or AI features".
- Modify: `infra/alwaysdata/README.md`, "Verification": a row "Process metrics arrive in Sentry from API and worker, staging and production". How to check: in Sentry, Explore, Metrics, `process.memory.rss` grouped by `service` and environment, a point every 30 s. Status: OPEN.

**Interfaces:**

- Consumes: `startProcessMetrics` from Task 1, through `@padvinder/monitoring`.

- [ ] **Step 1: Write the failing tests.**
  - In `start-api.test.ts`: `"the API sends sse.connections and db.pool gauges with service api"`. Start Sentry with a test transport, `startApi` against the test database with `intervalMs` reachable, either by passing `processMetricsIntervalMs` through `startApi`'s options (add an optional parameter) or with fake timers if the existing tests allow it. Open one SSE stream. Flush. Expect `sse.connections` with value 1 and `service` `api`. Then `stop()`, and expect no error from a sample after `pool.end()`.
  - The same for the worker: `db.pool.total` present with `service` `worker`, and no `sse.connections`.

- [ ] **Step 2: Run** `pnpm vitest run apps/api/src/start-api.test.ts apps/worker`. Expected: FAIL, with no metrics.

- [ ] **Step 3: Wire the sampler** as listed under Files, and write the three doc changes.

- [ ] **Step 4: Run** `pnpm check`. Expected: PASS, including `scripts/lib/doc-sections.test.ts` (it checks cited sections).

- [ ] **Step 5: Commit** with the message "Start the process metrics in the API and the worker".

After merging: on staging and, after the maintainer's approval, production, check the new Verification row in Sentry. Pull request 2 (`docs/superpowers/plans/2026-12-11-load-test.md`) builds on these metrics.
