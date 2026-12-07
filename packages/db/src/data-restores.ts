import { desc } from "drizzle-orm";
import type { Db } from "./client";
import { recordAudit } from "./audit-log";
import { dataRestores } from "./schema";

/**
 * Records that the database was restored from a backup taken at `backupTakenAt`. Phones then
 * resend what they sent since (`GET /api/me` reports the newest restore).
 */
export async function markRestored(
  db: Db,
  input: { backupTakenAt: Date; now: Date },
): Promise<{ id: string }> {
  return db.transaction(async (tx) => {
    const [row] = await tx
      .insert(dataRestores)
      .values({ restoredAt: input.now, backupTakenAt: input.backupTakenAt })
      .returning({ id: dataRestores.id });
    const id = row!.id;
    await recordAudit(tx, {
      actor: { kind: "system" },
      organizationId: null,
      action: "data.restored",
      subject: { type: "data_restore", id },
      details: { backupTakenAt: input.backupTakenAt.toISOString() },
    });
    return { id };
  });
}

/** The newest restore, by time of the restore and then ID; null when there never was one. */
export async function latestDataRestore(
  db: Db,
): Promise<{ id: string; backupTakenAt: Date } | null> {
  const [row] = await db
    .select({ id: dataRestores.id, backupTakenAt: dataRestores.backupTakenAt })
    .from(dataRestores)
    .orderBy(desc(dataRestores.restoredAt), desc(dataRestores.id))
    .limit(1);
  return row ?? null;
}
