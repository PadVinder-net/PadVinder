import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseArgs } from "node:util";

export type LoadTestArgs = {
  environment: "staging";
  users: number;
  steps: number[];
  checkIntervalS: number;
  stepMinutes: number;
  out: string;
  criteria: { writeP95Ms: number; mapP95Ms: number; maxMs: number };
};

export const usage = `Usage: pnpm infra:load-test --environment staging [options]

  --users <n>               Virtual users (default 100).
  --steps <n,n,...>         Users open during each ramp step, rising, the last equal to --users
                            (default 10,25,50,100).
  --check-interval-s <s>    Seconds between the drain checks of a round (default 10).
  --step-minutes <m>        Minutes per ramp step (default 3).
  --out <directory>         Where the result goes (default: a new temp directory).
  --write-p95-ms <ms>       Pass criterion: p95 of each write under this (default 1000).
  --map-p95-ms <ms>         Pass criterion: p95 of GET /api/map under this (default 2000).
  --max-ms <ms>             Pass criterion: no request over this (default 5000).`;

export class UsageError extends Error {
  constructor(problem: string) {
    super(`${problem}\n\n${usage}`);
    this.name = "UsageError";
  }
}

const parseOptions = {
  environment: { type: "string" },
  users: { type: "string", default: "100" },
  steps: { type: "string", default: "10,25,50,100" },
  "check-interval-s": { type: "string", default: "10" },
  "step-minutes": { type: "string", default: "3" },
  out: { type: "string" },
  "write-p95-ms": { type: "string", default: "1000" },
  "map-p95-ms": { type: "string", default: "2000" },
  "max-ms": { type: "string", default: "5000" },
} as const;

function positiveInteger(option: string, value: string): number {
  if (!/^\d+$/.test(value) || Number(value) === 0) {
    throw new UsageError(`--${option} must be a whole number above 0.`);
  }
  return Number(value);
}

function makeTempDirectory(): string {
  return mkdtempSync(join(tmpdir(), "padvinder-load-test-"));
}

export function parseLoadTestArgs(
  argv: string[],
  makeOutDirectory: () => string = makeTempDirectory,
): LoadTestArgs {
  let parsed: ReturnType<typeof parseArgs<{ options: typeof parseOptions }>>;
  try {
    parsed = parseArgs({
      // pnpm passes on the `--` of `pnpm infra:load-test`.
      args: argv[0] === "--" ? argv.slice(1) : argv,
      strict: true,
      allowPositionals: false,
      options: parseOptions,
    });
  } catch (error) {
    throw new UsageError(error instanceof Error ? error.message : String(error));
  }
  const { values } = parsed;
  if (values.environment !== "staging") {
    throw new UsageError("--environment must be staging; the load test never runs on production.");
  }
  const users = positiveInteger("users", values.users);
  const steps = values.steps.split(",").map((step) => positiveInteger("steps", step.trim()));
  if (steps.some((step, i) => i > 0 && step <= (steps[i - 1] ?? 0))) {
    throw new UsageError("--steps must rise.");
  }
  if (steps.some((step) => step > users)) {
    throw new UsageError("--steps may not go above --users.");
  }
  if (steps.at(-1) !== users) {
    throw new UsageError(
      "The last of --steps must equal --users: phase 2 starts a round for every user.",
    );
  }
  return {
    environment: "staging",
    users,
    steps,
    checkIntervalS: positiveInteger("check-interval-s", values["check-interval-s"]),
    stepMinutes: positiveInteger("step-minutes", values["step-minutes"]),
    out: values.out ?? makeOutDirectory(),
    criteria: {
      writeP95Ms: positiveInteger("write-p95-ms", values["write-p95-ms"]),
      mapP95Ms: positiveInteger("map-p95-ms", values["map-p95-ms"]),
      maxMs: positiveInteger("max-ms", values["max-ms"]),
    },
  };
}
