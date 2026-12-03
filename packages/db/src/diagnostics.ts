import type { Db } from "./client";
import { hasExtension, latestDrizzleMigration, postgisLibVersion, serverVersion } from "./sql";

export type DatabaseDiagnostics = {
  postgresVersion: string;
  postgisVersion: string | null;
  latestMigration: { name: string; createdAt: Date } | null;
};

export async function getDatabaseDiagnostics(db: Db): Promise<DatabaseDiagnostics> {
  const version = await serverVersion(db);
  let postgisVersion: string | null = null;
  if (await hasExtension(db, "postgis")) {
    postgisVersion = (await postgisLibVersion(db)) ?? null;
  }
  // created_at is the migration's own timestamp in milliseconds, not the time it was applied.
  const latest = await latestDrizzleMigration(db);
  return {
    // Without the distribution suffix: "18.1", not "18.1 (Debian 18.1-1.pgdg12+2)".
    postgresVersion: version?.split(" ")[0] ?? "",
    postgisVersion,
    latestMigration: latest
      ? { name: latest.name, createdAt: new Date(Number(latest.createdAt)) }
      : null,
  };
}
