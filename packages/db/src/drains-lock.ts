import { count, eq, max } from "drizzle-orm";
import type { Db, DbTransaction } from "./client";
import { drains, organizations, transectDrains, transects } from "./schema";
import { advisoryXactLock, utcMicrosText } from "./sql";

/** First key of the advisory lock that serializes changes to one organization's drains. */
export const DRAINS_LOCK_NAMESPACE = 7_301_200;

/** Takes the organization's drains lock until the transaction ends. */
export async function lockOrganizationDrains(
  tx: DbTransaction,
  organizationId: string,
): Promise<void> {
  await advisoryXactLock(tx, DRAINS_LOCK_NAMESPACE, organizationId);
}

/**
 * Says whether the organization's drains or transects changed:
 * `"{drains}:{moment}|{transect drains}:{moment}"`. The first part is the number of drains and their
 * newest `updated_at`; the second the number of `transect_drains` rows of the organization's
 * transects and the transects' newest `updated_at`; each moment with six decimals in UTC, empty for
 * none (`"0:|0:"`). Every insert raises a count and every update sets `updated_at`, so any change
 * gives another stamp. The transects count because an overview's `noLongerAlong` warnings depend on
 * their lines, drains and names. A stamp stored before the transect part existed never matches, so
 * such an import counts as outdated and is made again.
 */
export async function drainsStamp(tx: Db | DbTransaction, organizationId: string): Promise<string> {
  // One statement, so all three parts come from the same snapshot.
  const d = tx
    .select({ count: count().as("count"), at: utcMicrosText(max(drains.updatedAt)).as("at") })
    .from(drains)
    .where(eq(drains.organizationId, organizationId))
    .as("d");
  const td = tx
    .select({ count: count().as("count") })
    .from(transectDrains)
    .innerJoin(transects, eq(transects.id, transectDrains.transectId))
    .where(eq(transects.organizationId, organizationId))
    .as("td");
  const t = tx
    .select({ at: utcMicrosText(max(transects.updatedAt)).as("at") })
    .from(transects)
    .where(eq(transects.organizationId, organizationId))
    .as("t");
  const [row] = await tx
    .select({ drains: d.count, drainsAt: d.at, transectDrains: td.count, transectsAt: t.at })
    .from(d)
    .crossJoin(td)
    .crossJoin(t);
  // `utcMicrosText` ends in "Z"; a stamp's moments never had it, so stored stamps still match.
  const moment = (at: string | null) => (at === null ? "" : at.replace(/Z$/, ""));
  return `${row!.drains}:${moment(row!.drainsAt)}|${row!.transectDrains}:${moment(row!.transectsAt)}`;
}

export async function organizationExists(
  db: Db | DbTransaction,
  organizationId: string,
): Promise<boolean> {
  const found = await db
    .select({ id: organizations.id })
    .from(organizations)
    .where(eq(organizations.id, organizationId))
    .limit(1);
  return found.length > 0;
}
