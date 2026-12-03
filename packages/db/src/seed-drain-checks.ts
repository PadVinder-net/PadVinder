import {
  amsterdamDate,
  officialSpeciesIds,
  SAFETY_TEST,
  seasonBounds,
  seasonOf,
  type CreateDrainCheckRequest,
  type DrainCheckAnimal,
} from "@padvinder/contracts";
import { and, asc, eq } from "drizzle-orm";
import { v7 } from "uuid";
import type { Db } from "./client";
import { recordDrainCheck } from "./drain-checks";
import { startRound, stopRound } from "./rounds";
import { recordSafetyClearance } from "./safety-clearances";
import { drainChecks, drains, rounds, transectDrains, transects, users } from "./schema";

const MINUTE_MS = 60_000;

/** The moment `daysAgo` Amsterdam days before `now`'s Amsterdam date, at `hour:minute` Amsterdam time. */
function amsterdamMoment(now: Date, daysAgo: number, hour: number, minute: number): Date {
  const [year, month, day] = amsterdamDate(now).split("-").map(Number);
  const date = new Date(Date.UTC(year!, month! - 1, day! - daysAgo));
  const wanted = `${date.toISOString().slice(0, 10)} ${hour}:${minute}`;
  // Amsterdam is one hour ahead of UTC in winter and two in summer: try both.
  for (const offset of [1, 2]) {
    const moment = new Date(
      Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate(), hour - offset, minute),
    );
    const parts = new Intl.DateTimeFormat("en-GB", {
      timeZone: "Europe/Amsterdam",
      hour: "numeric",
      minute: "numeric",
      hourCycle: "h23",
    }).formatToParts(moment);
    const part = (type: string) => Number(parts.find((p) => p.type === type)?.value);
    if (`${amsterdamDate(moment)} ${part("hour")}:${part("minute")}` === wanted) return moment;
  }
  throw new Error(`No Amsterdam moment for ${wanted}`);
}

async function userIdOf(db: Db, email: string): Promise<string> {
  const [row] = await db.select({ id: users.id }).from(users).where(eq(users.email, email));
  if (!row) throw new Error(`Seed drain checks: no account ${email}`);
  return row.id;
}

/** The drains of the organization's transect with this name, in walking order, with their position. */
async function routeOf(db: Db, organizationId: string, name: string) {
  const [transect] = await db
    .select({ id: transects.id })
    .from(transects)
    .where(and(eq(transects.organizationId, organizationId), eq(transects.name, name)));
  if (!transect) throw new Error(`Seed drain checks: no transect ${name}`);
  const rows = await db
    .select({ id: drains.id, location: drains.location })
    .from(transectDrains)
    .innerJoin(drains, eq(drains.id, transectDrains.drainId))
    .where(eq(transectDrains.transectId, transect.id))
    .orderBy(asc(transectDrains.position));
  return { transectId: transect.id, drains: rows };
}

/**
 * A clearance for the season of each moment, passed an hour before the earliest moment of that
 * season (never before the season starts), as if taken just before going out.
 */
async function ensureClearances(db: Db, userId: string, moments: Date[]): Promise<void> {
  const bySeason = new Map<number, Date>();
  for (const moment of moments) {
    const season = seasonOf(moment);
    const earliest = bySeason.get(season);
    if (!earliest || moment < earliest) bySeason.set(season, moment);
  }
  for (const [season, earliest] of bySeason) {
    const start = seasonBounds(season).start;
    const passedAt = new Date(Math.max(earliest.getTime() - 60 * MINUTE_MS, start.getTime()));
    await recordSafetyClearance(db, {
      id: v7(),
      userId,
      testVersion: SAFETY_TEST.version,
      passedAt,
      now: passedAt,
    });
  }
}

type SeedCheck = Pick<CreateDrainCheckRequest, "outcome" | "failureReason" | "animals">;

const empty: SeedCheck = { outcome: "empty", failureReason: null, animals: [] };
const stuck: SeedCheck = { outcome: "failed", failureReason: "grate_stuck", animals: [] };

async function check(
  db: Db,
  input: {
    userId: string;
    roundId: string | null;
    drain: { id: string; location: { x: number; y: number } };
    observedAt: Date;
    content: SeedCheck;
  },
): Promise<void> {
  const result = await recordDrainCheck(db, {
    id: v7(),
    drainId: input.drain.id,
    roundId: input.roundId,
    observedAt: input.observedAt.toISOString(),
    location: {
      longitude: input.drain.location.x,
      latitude: input.drain.location.y,
      accuracyM: 6,
    },
    failureText: null,
    note: null,
    ...input.content,
    userId: input.userId,
    // Received at once, as with a good connection.
    now: input.observedAt,
  });
  if (result.outcome !== "created") {
    throw new Error(`Seed drain checks: a check was ${result.outcome}`);
  }
}

/** Walks the whole route from `startedAt`, one drain every three minutes, and stops. */
async function walk(
  db: Db,
  input: {
    userId: string;
    route: Awaited<ReturnType<typeof routeOf>>;
    startedAt: Date;
    contentOf: (index: number) => SeedCheck;
  },
): Promise<void> {
  const roundId = v7();
  const started = await startRound(db, {
    id: roundId,
    userId: input.userId,
    transectId: input.route.transectId,
    startedAt: input.startedAt,
    now: input.startedAt,
  });
  if (started.outcome !== "created") {
    throw new Error(`Seed drain checks: a round was ${started.outcome}`);
  }
  let at = input.startedAt;
  for (const [index, drain] of input.route.drains.entries()) {
    at = new Date(at.getTime() + 3 * MINUTE_MS);
    await check(db, {
      userId: input.userId,
      roundId,
      drain,
      observedAt: at,
      content: input.contentOf(index),
    });
  }
  const stopped = await stopRound(db, {
    roundId,
    userId: input.userId,
    endedAt: new Date(at.getTime() + 2 * MINUTE_MS),
  });
  if (stopped.outcome !== "stopped") {
    throw new Error(`Seed drain checks: a stop was ${stopped.outcome}`);
  }
}

/**
 * Gives the organization made-up rounds and drain checks, through the real functions. Does nothing
 * when the organization has any round or check. Run it after `seedTransects`.
 *
 * - `Rondje Noord`, walked by vrijwilliger@example.test yesterday from 21:00 Amsterdam time, so it
 *   is recently checked: its first drain is empty, its second has animals (gewone pad 2 alive and
 *   1 dead, the other animal "muis" 1 dead), its last failed (`grate_stuck`), the rest are empty.
 *   That last drain also failed 3 and 5 days ago, outside a round: "3x niet gelukt".
 * - `Stationsroute`, walked by coordinator-zuid@example.test 9 days ago, every drain empty, so it
 *   is due.
 * - Safety clearances for vrijwilliger@example.test and coordinator@example.test for the season of
 *   `now`, and for every season in which the seed has them check (likewise coordinator-zuid).
 */
export async function seedDrainChecks(
  db: Db,
  input: { organizationId: string; now: Date },
): Promise<void> {
  const { organizationId, now } = input;
  const [round] = await db
    .select({ id: rounds.id })
    .from(rounds)
    .where(eq(rounds.organizationId, organizationId))
    .limit(1);
  const [existing] = await db
    .select({ id: drainChecks.id })
    .from(drainChecks)
    .where(eq(drainChecks.organizationId, organizationId))
    .limit(1);
  if (round || existing) return;

  const volunteer = await userIdOf(db, "vrijwilliger@example.test");
  const coordinator = await userIdOf(db, "coordinator@example.test");
  const coordinatorSouth = await userIdOf(db, "coordinator-zuid@example.test");
  const north = await routeOf(db, organizationId, "Rondje Noord");
  const station = await routeOf(db, organizationId, "Stationsroute");

  const yesterday = amsterdamMoment(now, 1, 21, 0);
  const failedEarlier = [amsterdamMoment(now, 5, 20, 30), amsterdamMoment(now, 3, 20, 30)];
  const nineDaysAgo = amsterdamMoment(now, 9, 20, 0);

  await ensureClearances(db, volunteer, [now, yesterday, ...failedEarlier]);
  await ensureClearances(db, coordinator, [now]);
  await ensureClearances(db, coordinatorSouth, [nineDaysAgo]);

  const stuckDrain = north.drains.at(-1)!;
  for (const observedAt of failedEarlier) {
    await check(db, {
      userId: volunteer,
      roundId: null,
      drain: stuckDrain,
      observedAt,
      content: stuck,
    });
  }
  const animals: DrainCheckAnimal[] = [
    { kind: "species", speciesId: officialSpeciesIds.gewonePad, condition: "alive", count: 2 },
    { kind: "species", speciesId: officialSpeciesIds.gewonePad, condition: "dead", count: 1 },
    { kind: "other", otherName: "muis", condition: "dead", count: 1 },
  ];
  await walk(db, {
    userId: volunteer,
    route: north,
    startedAt: yesterday,
    contentOf: (index) =>
      index === north.drains.length - 1
        ? stuck
        : index === 1
          ? { outcome: "animals", failureReason: null, animals }
          : empty,
  });
  await walk(db, {
    userId: coordinatorSouth,
    route: station,
    startedAt: nineDaysAgo,
    contentOf: () => empty,
  });
}
