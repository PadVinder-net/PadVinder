import type { BrowserContext } from "@playwright/test";
import { asc, eq, inArray } from "drizzle-orm";
import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import pg from "pg";
import { drainChecks, rounds } from "../../packages/db/src/schema/drain-checks.ts";
import { loadRootEnv } from "../../scripts/load-env.ts";

const SESSION_COOKIE = "padvinder.session_token";

/**
 * Sets `passkey_verified_at` on the context's session in the dev database (`DATABASE_URL`, as the
 * dev server uses it), so an admin test acts as an admin without the passkey modal. A test helper
 * only: nothing in the release can do this. `at` is how long ago the confirmation happened
 * (default: now). Tests about passkeys use the real flow with a virtual authenticator instead.
 */
export async function confirmSession(
  context: BrowserContext,
  { minutesAgo = 0 }: { minutesAgo?: number } = {},
): Promise<void> {
  const cookies = await context.cookies();
  const cookie = cookies.find((c) => c.name === SESSION_COOKIE);
  if (!cookie) throw new Error("The context holds no session cookie.");
  const token = decodeURIComponent(cookie.value).split(".")[0];
  if (!token) throw new Error("The session cookie has no token.");

  loadRootEnv();
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString)
    throw new Error("DATABASE_URL is not set. Run scripts/setup-workspace.sh.");
  const client = new pg.Client({ connectionString });
  await client.connect();
  try {
    const result = await client.query(
      "update sessions set passkey_verified_at = now() - make_interval(mins => $2::int) where token = $1",
      [token, minutesAgo],
    );
    if (result.rowCount !== 1) {
      throw new Error(`Confirming the session updated ${result.rowCount} rows, not 1.`);
    }
  } finally {
    await client.end();
  }
}

async function withDevDb<T>(work: (db: NodePgDatabase) => Promise<T>): Promise<T> {
  loadRootEnv();
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString)
    throw new Error("DATABASE_URL is not set. Run scripts/setup-workspace.sh.");
  const client = new pg.Client({ connectionString });
  await client.connect();
  try {
    return await work(drizzle({ client }));
  } finally {
    await client.end();
  }
}

/** The round's row (`null` when there is none) and its drain checks, in the dev database. */
export async function readRound(roundId: string): Promise<{
  round: { endedAt: Date | null } | null;
  checks: { id: string; observedAt: Date }[];
}> {
  return withDevDb(async (db) => {
    const found = await db
      .select({ endedAt: rounds.endedAt })
      .from(rounds)
      .where(eq(rounds.id, roundId));
    const checks = await db
      .select({ id: drainChecks.id, observedAt: drainChecks.observedAt })
      .from(drainChecks)
      .where(eq(drainChecks.roundId, roundId))
      .orderBy(asc(drainChecks.id));
    return { round: found[0] ?? null, checks };
  });
}

/**
 * Deletes the drain checks with these IDs (their animals go with them) and then the round, as a
 * restore from an older backup would have lost them. A test helper only: nothing in the release
 * deletes a check or a round.
 */
export async function deleteRoundAndChecks(roundId: string, checkIds: string[]): Promise<void> {
  await withDevDb((db) =>
    db.transaction(async (tx) => {
      const checks = await tx
        .delete(drainChecks)
        .where(inArray(drainChecks.id, checkIds))
        .returning({ id: drainChecks.id });
      if (checks.length !== checkIds.length) {
        throw new Error(`Deleted ${checks.length} drain checks, not ${checkIds.length}.`);
      }
      const deleted = await tx
        .delete(rounds)
        .where(eq(rounds.id, roundId))
        .returning({ id: rounds.id });
      if (deleted.length !== 1) throw new Error(`Deleted ${deleted.length} rounds, not 1.`);
    }),
  );
}
