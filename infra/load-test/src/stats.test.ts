import { expect, test } from "vitest";
import { parseLoadTestArgs } from "./args.ts";
import { summarize, verdict, type Sample } from "./stats.ts";

const args = parseLoadTestArgs(["--environment", "staging", "--out", "/tmp/x"]);

function samples(endpoint: string, msList: number[], status: Sample["status"] = 200): Sample[] {
  return msList.map((ms) => ({ endpoint, status, ms }));
}

const writes = ["POST /api/rounds", "POST /api/drain-checks", "POST /api/rounds/{roundId}/stop"];

function passingSamples(): Sample[] {
  return [...writes, "GET /api/map"].flatMap((endpoint) => samples(endpoint, [100, 200]));
}

test("p95 of 1..100 is 95", () => {
  const msList = Array.from({ length: 100 }, (_, i) => i + 1);
  expect(summarize(samples("GET /api/map", msList))["GET /api/map"]).toEqual({
    count: 100,
    p50: 50,
    p95: 95,
    max: 100,
    errors: 0,
  });
});

test("statistics are kept per endpoint", () => {
  const summary = summarize([
    ...samples("GET /api/map", [10]),
    ...samples("POST /api/rounds", [20, 30]),
  ]);
  expect(Object.keys(summary).sort()).toEqual(["GET /api/map", "POST /api/rounds"]);
  expect(summary["POST /api/rounds"]?.count).toBe(2);
});

test("a 5xx, a timeout and a network error count as errors; a 200 on a resend does not", () => {
  const summary = summarize([
    { endpoint: "POST /api/drain-checks", status: 503, ms: 10 },
    { endpoint: "POST /api/drain-checks", status: 404, ms: 10 },
    { endpoint: "POST /api/drain-checks", status: "timeout", ms: 10 },
    { endpoint: "POST /api/drain-checks", status: "network", ms: 10 },
    { endpoint: "POST /api/drain-checks", status: 201, ms: 10 },
    { endpoint: "POST /api/drain-checks", status: 200, ms: 10, resend: true },
  ]);
  expect(summary["POST /api/drain-checks"]).toMatchObject({ count: 6, errors: 4 });
});

test("verdict passes when every criterion holds", () => {
  expect(verdict(summarize(passingSamples()), args, 0)).toEqual({ pass: true, reasons: [] });
});

test("verdict fails on a write p95 of 1001 ms and names the endpoint", () => {
  const result = verdict(
    summarize([...passingSamples(), ...samples("POST /api/drain-checks", Array(40).fill(1001))]),
    args,
    0,
  );
  expect(result.pass).toBe(false);
  expect(result.reasons).toEqual([
    "POST /api/drain-checks: p95 is 1001 ms, the limit is under 1000 ms.",
  ]);
});

test("verdict fails on a map p95 of 2000 ms", () => {
  const result = verdict(
    summarize([...passingSamples(), ...samples("GET /api/map", Array(40).fill(2000))]),
    args,
    0,
  );
  expect(result.reasons).toEqual(["GET /api/map: p95 is 2000 ms, the limit is under 2000 ms."]);
});

test("verdict fails on one request over the maximum, on any endpoint", () => {
  const result = verdict(
    summarize([...passingSamples(), ...samples("GET /api/species", [5001])]),
    args,
    0,
  );
  expect(result.reasons).toEqual([
    "GET /api/species: slowest request took 5001 ms, the limit is 5000 ms.",
  ]);
});

test("verdict fails on an error on any endpoint", () => {
  const result = verdict(
    summarize([...passingSamples(), ...samples("GET /api/me", [10], "timeout")]),
    args,
    0,
  );
  expect(result.reasons).toEqual(["GET /api/me: 1 error (4xx, 5xx, timeout or network)."]);
});

test("verdict fails on a 409 on POST /api/rounds", () => {
  const result = verdict(
    summarize([...passingSamples(), ...samples("POST /api/rounds", [10], 409)]),
    args,
    0,
  );
  expect(result.pass).toBe(false);
  expect(result.reasons).toEqual(["POST /api/rounds: 1 error (4xx, 5xx, timeout or network)."]);
});

test("verdict fails when one check is lost or doubled", () => {
  const result = verdict(summarize(passingSamples()), args, 1);
  expect(result.pass).toBe(false);
  expect(result.reasons).toEqual(["1 drain check was lost or stored twice."]);
});

test("verdict fails when a write or the map was never measured", () => {
  const result = verdict(summarize(samples("GET /api/map", [10])), args, 0);
  expect(result.reasons).toEqual(writes.map((endpoint) => `${endpoint}: no requests measured.`));
});
