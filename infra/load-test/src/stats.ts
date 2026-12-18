import type { LoadTestArgs } from "./args.ts";

/** One request. `endpoint` is the route template (`POST /api/rounds/{roundId}/stop`), never a URL with IDs. */
export type Sample = {
  endpoint: string;
  status: number | "timeout" | "network";
  ms: number;
  resend?: boolean;
};

export type EndpointSummary = {
  count: number;
  p50: number;
  p95: number;
  max: number;
  errors: number;
};

export const writeEndpoints = [
  "POST /api/rounds",
  "POST /api/drain-checks",
  "POST /api/rounds/{roundId}/stop",
] as const;

export const mapEndpoint = "GET /api/map";

export function isError(status: Sample["status"]): boolean {
  return typeof status !== "number" || status >= 400;
}

/** Nearest-rank percentile of ascending values. */
function percentile(sorted: number[], p: number): number {
  return sorted[Math.max(0, Math.ceil((p / 100) * sorted.length) - 1)] ?? 0;
}

export function summarize(samples: Sample[]): Record<string, EndpointSummary> {
  const byEndpoint = new Map<string, Sample[]>();
  for (const sample of samples) {
    const list = byEndpoint.get(sample.endpoint) ?? [];
    list.push(sample);
    byEndpoint.set(sample.endpoint, list);
  }
  const summary: Record<string, EndpointSummary> = {};
  for (const [endpoint, list] of byEndpoint) {
    const sorted = list.map((sample) => sample.ms).sort((a, b) => a - b);
    summary[endpoint] = {
      count: list.length,
      p50: percentile(sorted, 50),
      p95: percentile(sorted, 95),
      max: sorted.at(-1) ?? 0,
      errors: list.filter((sample) => isError(sample.status)).length,
    };
  }
  return summary;
}

export function verdict(
  summary: ReturnType<typeof summarize>,
  args: LoadTestArgs,
  lostOrDoubled: number,
): { pass: boolean; reasons: string[] } {
  const reasons: string[] = [];
  const p95Limits: [string, number][] = [
    ...writeEndpoints.map((endpoint): [string, number] => [endpoint, args.criteria.writeP95Ms]),
    [mapEndpoint, args.criteria.mapP95Ms],
  ];
  for (const [endpoint, limit] of p95Limits) {
    const stats = summary[endpoint];
    if (stats === undefined) {
      reasons.push(`${endpoint}: no requests measured.`);
    } else if (stats.p95 >= limit) {
      reasons.push(`${endpoint}: p95 is ${stats.p95} ms, the limit is under ${limit} ms.`);
    }
  }
  for (const [endpoint, stats] of Object.entries(summary)) {
    if (stats.errors > 0) {
      const noun = stats.errors === 1 ? "error" : "errors";
      reasons.push(`${endpoint}: ${stats.errors} ${noun} (4xx, 5xx, timeout or network).`);
    }
    if (stats.max > args.criteria.maxMs) {
      reasons.push(
        `${endpoint}: slowest request took ${stats.max} ms, the limit is ${args.criteria.maxMs} ms.`,
      );
    }
  }
  if (lostOrDoubled > 0) {
    const checks = lostOrDoubled === 1 ? "drain check was" : "drain checks were";
    reasons.push(`${lostOrDoubled} ${checks} lost or stored twice.`);
  }
  return { pass: reasons.length === 0, reasons };
}
