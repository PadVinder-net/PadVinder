import pg from "pg";
import { loadRootEnv } from "../../scripts/load-env.ts";
import { SAFETY_TEST } from "../../packages/contracts/src/safety-test.ts";
import { seasonOf } from "../../packages/contracts/src/seasons.ts";

/**
 * Gives the account of `address` a safety clearance for the current season in the dev database
 * (`DATABASE_URL`, as the dev server uses it), so a test about rounds or checks skips the safety
 * test. A test helper only: nothing in the release can do this.
 */
export async function grantSafetyClearance(address: string): Promise<void> {
  loadRootEnv();
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString)
    throw new Error("DATABASE_URL is not set. Run scripts/setup-workspace.sh.");
  const client = new pg.Client({ connectionString });
  await client.connect();
  try {
    const result = await client.query(
      `insert into safety_clearances (id, user_id, season, test_version, passed_at)
       select uuidv7(), id, $2, $3, now() from users where email = $1`,
      [address, seasonOf(new Date()), SAFETY_TEST.version],
    );
    if (result.rowCount !== 1) {
      throw new Error(`Granting a clearance inserted ${result.rowCount} rows, not 1.`);
    }
  } finally {
    await client.end();
  }
}
