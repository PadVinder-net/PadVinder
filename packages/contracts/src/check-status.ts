import { z } from "zod";
import { amsterdamDaysBetween } from "./seasons";

/** From this many Amsterdam days after the last check a drain may be checked again. */
export const DRAIN_RECHECK_DAYS = 2;
/** From this many Amsterdam days after the last check a drain is due. */
export const DRAIN_DUE_DAYS = 7;
/** How long after a check its maker may still change it. */
export const CHECK_CHANGE_WINDOW_MS = 24 * 60 * 60_000;
/** A round without activity for this long is closed by the system. */
export const ROUND_IDLE_CLOSE_MS = 60 * 60_000;
/** The number of failed attempts in a row after which a drain is flagged. */
export const FAILED_ATTEMPTS_FLAG = 3;
/** A moment sent by a phone may be at most this far ahead of the server's clock. */
export const MAX_CLOCK_AHEAD_MS = 5 * 60_000;

export const drainStatusSchema = z.enum(["recentlyChecked", "canRecheck", "due"]);
export type DrainStatus = z.infer<typeof drainStatusSchema>;

/** In this order, which is the sort order of Vanavond. */
export const routeStatusSchema = z.enum(["due", "beingWalked", "canRecheck", "recentlyChecked"]);
export type RouteStatus = z.infer<typeof routeStatusSchema>;

export function drainStatusFor(lastCheckedAt: Date | null, now: Date): DrainStatus {
  if (lastCheckedAt === null) return "due";
  const days = amsterdamDaysBetween(lastCheckedAt, now);
  if (days >= DRAIN_DUE_DAYS) return "due";
  if (days >= DRAIN_RECHECK_DAYS) return "canRecheck";
  return "recentlyChecked";
}

/**
 * The status of a drain route. A running round wins. Otherwise the drain that was
 * attempted longest ago decides; a drain never attempted (or a route without drains) is due.
 */
export function routeStatusFor(input: {
  drainLastAttemptAt: (Date | null)[];
  hasRunningRound: boolean;
  now: Date;
}): { status: RouteStatus; decidingAttemptAt: Date | null } {
  if (input.hasRunningRound) return { status: "beingWalked", decidingAttemptAt: null };
  const { drainLastAttemptAt, now } = input;
  if (drainLastAttemptAt.length === 0 || drainLastAttemptAt.some((at) => at === null)) {
    return { status: "due", decidingAttemptAt: null };
  }
  const oldest = (drainLastAttemptAt as Date[]).reduce((a, b) => (b < a ? b : a));
  return { status: drainStatusFor(oldest, now), decidingAttemptAt: oldest };
}
