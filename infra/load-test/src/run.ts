import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { getRound } from "@padvinder/api-client/generated";
import { createClient } from "@padvinder/api-client/generated/client";
import { environmentDirectory } from "@padvinder/infra-alwaysdata/environments";
import type { Remote } from "@padvinder/infra-alwaysdata/remote";
import type { LoadTestArgs } from "./args.ts";
import {
  checkDelaysMs,
  eveningStartOffsetsMs,
  phasePlan,
  type PhaseWindow,
  type PlannedPhase,
} from "./phases.ts";
import { summarize, verdict, type EndpointSummary, type Sample } from "./stats.ts";
import { createVirtualUser, type VirtualUser } from "./virtual-user.ts";

export type LoadTestDeps = {
  remote: Remote;
  /** The environment's `PUBLIC_ORIGIN`: where the users go, and their `Origin` header. */
  publicOrigin: string;
  now(): Date;
  sleep(ms: number): Promise<void>;
  /** Progress lines; never a cookie. */
  log(line: string): void;
};

export type LoadTestResult = {
  environment: string;
  users: number;
  phases: PhaseWindow[];
  endpoints: Record<string, EndpointSummary>;
  verdict: { pass: boolean; reasons: string[] };
  reconnects: Record<string, number>;
  checks: { sent: number; resent: number; stored: number; lost: number; doubled: number };
  /** Users that stopped early because an action of theirs failed. */
  stoppedUsers: number;
};

// About 5% of drain checks are sent a second time with the same ID, as the field queue does
// after a dropped connection (docs/superpowers/specs/2026-12-11-load-test-design.md,
// "3. The load script").
const RESEND_SHARE = 0.05;
const REAL_CHECK_INTERVAL_S = 600;

export class Interrupted extends Error {
  constructor() {
    super("Interrupted with Ctrl-C");
    this.name = "Interrupted";
  }
}

/** Setup refused, because LoadTest data exists; its line has been logged. */
export class SetupRefused extends Error {
  constructor(line: string) {
    super(line);
    this.name = "SetupRefused";
  }
}

const adminCommand = (command: string) =>
  `cd -- ${environmentDirectory("staging")}/current && NODEJS_VERSION=24 node --env-file=release.env --env-file=../../.env api/dist/admin.js ${command}`;

type SetupOutput = {
  organizationId: string;
  transects: { transectId: string; drainIds: string[] }[];
  users: { userId: string; cookie: string }[];
};

function parseSetupOutput(stdout: string, users: number): SetupOutput {
  // The last JSON line: a login shell may print something before it.
  const line = stdout
    .split("\n")
    .map((one) => one.trim())
    .findLast((one) => one.startsWith("{"));
  const parsed = line === undefined ? undefined : (JSON.parse(line) as Partial<SetupOutput>);
  if (
    typeof parsed?.organizationId !== "string" ||
    !Array.isArray(parsed.transects) ||
    parsed.transects.length === 0 ||
    !parsed.transects.every(
      (one) => typeof one?.transectId === "string" && Array.isArray(one.drainIds),
    ) ||
    !Array.isArray(parsed.users) ||
    parsed.users.length !== users ||
    !parsed.users.every((one) => typeof one?.cookie === "string")
  ) {
    throw new Error("load-test-setup printed no usable JSON line");
  }
  return parsed as SetupOutput;
}

/** The refusal line of a setup that found LoadTest data, from the error `Remote` throws. */
function refusalLine(error: unknown): string | undefined {
  const message = error instanceof Error ? error.message : String(error);
  const line = message.split("\n").find((one) => one.includes("load-test-teardown"));
  if (line === undefined) return undefined;
  const start = line.lastIndexOf("load-test-setup: ");
  return start === -1 ? line.trim() : line.slice(start).trim();
}

/**
 * Waits until every user's task has settled, then rethrows the first rejection. Teardown must not
 * start while a request is in flight: a round or check stored after its deletes would make them
 * fail on a foreign key.
 */
async function settleAll(tasks: Promise<unknown>[]): Promise<void> {
  const results = await Promise.allSettled(tasks);
  const rejected = results.find((result) => result.status === "rejected");
  if (rejected !== undefined) throw rejected.reason;
}

const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error));

type Volunteer = {
  number: number;
  user: VirtualUser;
  cookie: string;
  transect: { transectId: string; drainIds: string[] };
  roundId?: string;
  stopped: boolean;
};

/**
 * Runs the load test against staging: setup over SSH, the phases, the check that every drain
 * check is stored once, the result files in `args.out`, and teardown over SSH, also after a
 * failure or Ctrl-C. Setup refused because LoadTest data exists: no phase and no teardown, since
 * that data may belong to a run still going.
 */
export async function runLoadTest(
  args: LoadTestArgs,
  deps: LoadTestDeps,
): Promise<{ pass: boolean }> {
  const { remote, log } = deps;
  let interrupt = () => {};
  const interrupted = new Promise<never>((_, reject) => {
    interrupt = () => reject(new Interrupted());
  });
  interrupted.catch(() => {});
  let wasInterrupted = false;
  const onSigint = () => {
    if (wasInterrupted) return;
    wasInterrupted = true;
    log("Interrupted: stopping the users, then tearing down. Wait for the teardown to finish.");
    interrupt();
  };
  const wait = (ms: number) => Promise.race([deps.sleep(ms), interrupted]);

  const samples: Sample[] = [];
  const phases: PhaseWindow[] = [];
  const reconnects: Record<string, number> = {};
  let currentPhase = "setup";
  const volunteers: Volunteer[] = [];
  let tearDown = false;

  const stopUser = (volunteer: Volunteer, error: unknown) => {
    if (error instanceof Interrupted) throw error;
    volunteer.stopped = true;
    log(`User ${volunteer.number} stopped: ${messageOf(error)}`);
  };

  const runPhase = async (planned: PlannedPhase, work: () => Promise<void>) => {
    currentPhase = planned.phase;
    reconnects[planned.phase] = 0;
    const started = deps.now();
    log(`Phase ${planned.phase}: started ${started.toISOString()}`);
    await work();
    if (planned.durationMs !== undefined) {
      const left = planned.durationMs - (deps.now().getTime() - started.getTime());
      if (left > 0) await wait(left);
    }
    const ended = deps.now();
    phases.push({
      phase: planned.phase,
      startedAt: started.toISOString(),
      endedAt: ended.toISOString(),
    });
    log(`Phase ${planned.phase}: ended ${ended.toISOString()}`);
  };

  const body = async (): Promise<{ pass: boolean }> => {
    log(`Setup: ${args.users} users`);
    let stdout: string;
    try {
      ({ stdout } = await remote.exec(adminCommand(`load-test-setup --users ${args.users}`)));
    } catch (error) {
      const refusal = refusalLine(error);
      if (refusal !== undefined) {
        log(refusal);
        throw new SetupRefused(refusal);
      }
      // A setup that failed in another way may still have written its data.
      tearDown = true;
      throw error;
    }
    tearDown = true;
    const setup = parseSetupOutput(stdout, args.users);
    if (wasInterrupted) throw new Interrupted();

    for (const [i, user] of setup.users.entries()) {
      volunteers.push({
        number: i + 1,
        cookie: user.cookie,
        transect: setup.transects[i % setup.transects.length]!,
        stopped: false,
        user: createVirtualUser({
          baseUrl: deps.publicOrigin,
          origin: deps.publicOrigin,
          cookie: user.cookie,
          organizationId: setup.organizationId,
          record: (sample) => samples.push(sample),
          onReconnect: () => {
            reconnects[currentPhase] = (reconnects[currentPhase] ?? 0) + 1;
          },
        }),
      });
    }

    let open = 0;
    for (const planned of phasePlan(args)) {
      const phase = planned.phase;
      if (phase.startsWith("0 ")) {
        await runPhase(planned, async () => {});
      } else if (phase.startsWith("1 ")) {
        const opening = volunteers.slice(open, planned.users);
        open = planned.users ?? open;
        await runPhase(planned, async () => {
          await settleAll(
            opening.map((one) => one.user.openApp().catch((error) => stopUser(one, error))),
          );
        });
      } else if (phase.startsWith("2 ")) {
        const offsets = eveningStartOffsetsMs(volunteers.length);
        await runPhase(planned, async () => {
          await settleAll(
            volunteers.map(async (one, i) => {
              await wait(offsets[i] ?? 0);
              if (one.stopped) return;
              try {
                one.roundId = await one.user.startRound(one.transect.transectId);
              } catch (error) {
                stopUser(one, error);
              }
            }),
          );
        });
      } else if (phase.startsWith("3 ")) {
        await runPhase(planned, async () => {
          await settleAll(
            volunteers.map(async (one) => {
              if (one.stopped || one.roundId === undefined) return;
              const delays = checkDelaysMs(args.checkIntervalS);
              try {
                for (const [i, drainId] of one.transect.drainIds
                  .slice(0, delays.length)
                  .entries()) {
                  await wait(delays[i] ?? 0);
                  await one.user.checkDrain(drainId, { resend: Math.random() < RESEND_SHARE });
                }
                await one.user.stopRound();
              } catch (error) {
                stopUser(one, error);
              }
            }),
          );
        });
      } else {
        await runPhase(planned, async () => {
          for (const one of volunteers) one.user.closeApp();
        });
      }
    }
    currentPhase = "verification";

    const checks = await verifyChecks(volunteers, deps, log);
    const endpoints = summarize(samples);
    const outcome = verdict(endpoints, args, checks.lost + checks.doubled);
    const result: LoadTestResult = {
      environment: args.environment,
      users: args.users,
      phases,
      endpoints,
      verdict: outcome,
      reconnects,
      checks: { ...checks, resent: samples.filter((sample) => sample.resend).length },
      stoppedUsers: volunteers.filter((one) => one.stopped).length,
    };
    await mkdir(args.out, { recursive: true });
    await writeFile(join(args.out, "result.json"), `${JSON.stringify(result, null, 2)}\n`);
    await writeFile(join(args.out, "result.md"), renderMarkdown(result));
    log(`Result: ${outcome.pass ? "pass" : "fail"}, written to ${args.out}`);
    for (const reason of outcome.reasons) log(`  ${reason}`);
    return { pass: outcome.pass };
  };

  process.on("SIGINT", onSigint);
  let outcome: { pass: boolean } | undefined;
  let failure: { error: unknown } | undefined;
  try {
    outcome = await body();
  } catch (error) {
    failure = { error };
  }
  for (const one of volunteers) one.user.closeApp();
  if (tearDown) {
    try {
      const { stdout } = await remote.exec(adminCommand("load-test-teardown"));
      log(`Teardown: ${stdout.trim().split("\n").at(-1) ?? ""}`);
    } catch (error) {
      log(
        `Teardown failed: ${messageOf(error)}. Run load-test-teardown on staging by hand (infra/alwaysdata/README.md, "Load test").`,
      );
      failure ??= { error };
    }
  }
  process.off("SIGINT", onSigint);
  if (failure !== undefined) throw failure.error;
  return outcome!;
}

/**
 * Reads every round back and compares its stored checks with the IDs its user sent. A round that
 * cannot be read counts all its checks as lost. These reads are not samples: the app does not make
 * them, and they come after the last phase.
 */
async function verifyChecks(
  volunteers: Volunteer[],
  deps: LoadTestDeps,
  log: (line: string) => void,
): Promise<{ sent: number; stored: number; lost: number; doubled: number }> {
  let sent = 0;
  let stored = 0;
  let lost = 0;
  let doubled = 0;
  for (const one of volunteers) {
    const sentIds = one.user.sentCheckIds();
    sent += sentIds.length;
    if (one.roundId === undefined) continue;
    const client = createClient({
      baseUrl: deps.publicOrigin,
      headers: { cookie: one.cookie, origin: deps.publicOrigin },
    });
    const { data } = await getRound({ client, path: { roundId: one.roundId } }).catch(() => ({
      data: undefined,
    }));
    if (data === undefined) {
      log(`User ${one.number}: the round could not be read back; its checks count as lost.`);
      lost += sentIds.length;
      continue;
    }
    const counts = new Map<string, number>();
    for (const check of data.checks) counts.set(check.id, (counts.get(check.id) ?? 0) + 1);
    stored += data.checks.length;
    for (const id of sentIds) {
      const count = counts.get(id) ?? 0;
      if (count === 0) lost++;
      if (count > 1) doubled += count - 1;
    }
  }
  return { sent, stored, lost, doubled };
}

function renderMarkdown(result: LoadTestResult): string {
  const rows = (cells: (string | number)[][]) => cells.map((row) => `| ${row.join(" | ")} |`);
  const phase = (prefix: string) => result.phases.filter((one) => one.phase.startsWith(prefix));
  const lastRamp = phase("1 ").at(-1);
  const rounds = phase("3 ")[0];
  const roundsSeconds =
    rounds === undefined
      ? 0
      : Math.round((Date.parse(rounds.endedAt) - Date.parse(rounds.startedAt)) / 1000);
  return [
    `# Load test on ${result.environment}: ${result.users} users`,
    "",
    `**Verdict: ${result.verdict.pass ? "pass" : "fail"}** (response times and losses; memory and CPU are read in Sentry, below).`,
    "",
    ...(result.verdict.reasons.length === 0
      ? []
      : [...result.verdict.reasons.map((reason) => `- ${reason}`), ""]),
    "## Phases (UTC)",
    "",
    "| Phase | Started | Ended | Event stream reconnects |",
    "| --- | --- | --- | --- |",
    ...rows(
      result.phases.map((one) => [
        one.phase,
        one.startedAt,
        one.endedAt,
        result.reconnects[one.phase] ?? 0,
      ]),
    ),
    "",
    "## Requests",
    "",
    "| Endpoint | Count | p50 ms | p95 ms | Max ms | Errors |",
    "| --- | --- | --- | --- | --- | --- |",
    ...rows(
      Object.entries(result.endpoints).map(([endpoint, stats]) => [
        `\`${endpoint}\``,
        stats.count,
        stats.p50,
        stats.p95,
        stats.max,
        stats.errors,
      ]),
    ),
    "",
    "## Drain checks",
    "",
    `Sent ${result.checks.sent} (plus ${result.checks.resent} resends with the same ID), stored ${result.checks.stored}, lost ${result.checks.lost}, stored twice ${result.checks.doubled}. Users stopped early: ${result.stoppedUsers}.`,
    "",
    "## Reading Sentry",
    "",
    "In Sentry, project `padvinder-server`, environment `staging`: the gauges `process.memory.rss`, `process.cpu.utilization` and `process.event_loop.delay_p99`, split by the tag `service` (`api`, `worker`), over the phase windows above. Read production's `api` and `worker` at rest in the same window.",
    "",
    `- **RAM per open app** = (RSS of \`api\` at the end of ${lastRamp?.phase ?? "the last ramp step"} − RSS in 0 baseline) ÷ ${result.users}.`,
    `- **CPU per drain check** = (mean \`process.cpu.utilization\` of \`api\` in 3 rounds − its mean in 0 baseline) × ${roundsSeconds} s ÷ ${result.checks.sent} checks.`,
    `- **CPU per user at the real pace** (one check per 10 minutes) = CPU per drain check ÷ ${REAL_CHECK_INTERVAL_S} s.`,
    "- **Memory:** staging `api` RSS at the end of the ramp, plus staging `worker` and production's `api` and `worker` at rest, stays under 800 MB.",
    "- **CPU:** `api` utilization stays under 0.7 in 2 evening start, and event-loop delay p99 under 200 ms.",
    "- **Memory returns:** in 4 cool-down, `api` RSS comes back to within 20% of 0 baseline.",
    "",
  ].join("\n");
}

/** Runs the load test and returns the exit code: 0 pass, 1 fail or error, 130 after Ctrl-C. */
export async function runLoadTestToExitCode(
  args: LoadTestArgs,
  deps: LoadTestDeps,
): Promise<number> {
  try {
    const { pass } = await runLoadTest(args, deps);
    return pass ? 0 : 1;
  } catch (error) {
    if (error instanceof Interrupted) return 130;
    if (!(error instanceof SetupRefused)) deps.log(`Load test stopped: ${messageOf(error)}`);
    return 1;
  }
}
