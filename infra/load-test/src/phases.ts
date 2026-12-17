import type { LoadTestArgs } from "./args.ts";

/** When a phase ran, in ISO 8601 UTC, so the Sentry charts can be read per phase. */
export type PhaseWindow = { phase: string; startedAt: string; endedAt: string };

/** A phase to run. Without `durationMs` it lasts until its users are done. */
export type PlannedPhase = { phase: string; users?: number; durationMs?: number };

const minuteMs = 60_000;
export const baselineMs = 3 * minuteMs;
export const eveningStartSpreadMs = 2 * minuteMs;
export const coolDownMs = 3 * minuteMs;
export const checksPerRound = 12;
export const checkJitterMs = 3_000;

export function phasePlan(args: LoadTestArgs): PlannedPhase[] {
  return [
    { phase: "0 baseline", durationMs: baselineMs },
    ...args.steps.map((users) => ({
      phase: `1 ramp ${users} users`,
      users,
      durationMs: args.stepMinutes * minuteMs,
    })),
    { phase: "2 evening start", users: args.users, durationMs: eveningStartSpreadMs },
    { phase: "3 rounds", users: args.users },
    { phase: "4 cool-down", durationMs: coolDownMs },
  ];
}

/** When each user starts a round, counted from the start of phase 2. */
export function eveningStartOffsetsMs(users: number): number[] {
  return Array.from({ length: users }, (_, i) => (i * eveningStartSpreadMs) / users);
}

/** The wait before each check of a round. `random` returns values in [0, 1), as `Math.random`. */
export function checkDelaysMs(
  checkIntervalS: number,
  random: () => number = Math.random,
): number[] {
  return Array.from({ length: checksPerRound }, () =>
    Math.max(0, checkIntervalS * 1_000 + (random() * 2 - 1) * checkJitterMs),
  );
}
