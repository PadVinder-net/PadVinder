import { afterEach, beforeEach, expect, test, vi } from "vitest";

const histogram = vi.hoisted(() => ({
  enable: vi.fn(),
  disable: vi.fn(),
  percentile: vi.fn(() => 0),
  reset: vi.fn(),
}));

vi.mock("node:perf_hooks", async (importOriginal) => ({
  ...(await importOriginal<typeof import("node:perf_hooks")>()),
  monitorEventLoopDelay: () => histogram,
}));

const { startProcessMetrics } = await import("./process-metrics");
const { closeMonitoring, startServerMonitoring } = await import("./server");
const { createTestTransport } = await import("./testing");

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setInterval", "clearInterval", "performance"] });
  vi.clearAllMocks();
});

afterEach(async () => {
  vi.useRealTimers();
  await closeMonitoring();
});

test("the event-loop histogram is reset after each sample and disabled on stop", async () => {
  const settings = {
    dsn: undefined,
    browserDsn: undefined,
    environment: "staging",
    release: "a",
  } as const;
  startServerMonitoring({ service: "api", settings, transport: createTestTransport().transport });
  const stop = startProcessMetrics({ service: "api", intervalMs: 1000 });
  expect(histogram.enable).toHaveBeenCalledOnce();

  await vi.advanceTimersByTimeAsync(2000);

  expect(histogram.percentile).toHaveBeenCalledTimes(2);
  expect(histogram.reset).toHaveBeenCalledTimes(2);
  expect(histogram.percentile.mock.invocationCallOrder[0]).toBeLessThan(
    histogram.reset.mock.invocationCallOrder[0]!,
  );
  expect(histogram.percentile.mock.invocationCallOrder[1]).toBeLessThan(
    histogram.reset.mock.invocationCallOrder[1]!,
  );
  expect(histogram.reset.mock.invocationCallOrder[0]).toBeLessThan(
    histogram.percentile.mock.invocationCallOrder[1]!,
  );
  expect(histogram.disable).not.toHaveBeenCalled();
  stop();
  stop();
  expect(histogram.disable).toHaveBeenCalledOnce();
});
