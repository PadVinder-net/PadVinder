// Restores a decrypted backup into an empty database with PostGIS, as a user without superuser
// rights. Prints only counts: never `pg_restore`'s output, a row or a setting. Exit 0 only when
// the restore succeeded.
//
//   pnpm restore:backup --file <decrypted .dump> --container <name>
//       starts a local PostGIS container, restores into it, keeps it and prints its DATABASE_URL
//   pnpm restore:backup --file <decrypted .dump> --database-url-env <NAME>
//       restores into the database whose URL is in the environment variable NAME
import { access } from "node:fs/promises";
import { parseArgs } from "node:util";
import {
  restoreBackup,
  startRestoreContainer,
  type RestoreReport,
  type RestoreTarget,
} from "./lib/pg-restore.ts";

const USAGE =
  "Usage: pnpm restore:backup --file <decrypted .dump> (--container <name> | --database-url-env <NAME>)";

function usage(message?: string): never {
  if (message) console.error(message);
  console.error(USAGE);
  process.exit(2);
}

let values: { file?: string; container?: string; "database-url-env"?: string };
try {
  ({ values } = parseArgs({
    options: {
      file: { type: "string" },
      container: { type: "string" },
      "database-url-env": { type: "string" },
    },
    strict: true,
    allowPositionals: false,
  }));
} catch (error) {
  usage((error as Error).message);
}

const { file, container, "database-url-env": urlEnv } = values;
if (!file) usage("--file is required.");
if ((container === undefined) === (urlEnv === undefined)) {
  usage("Give either --container or --database-url-env.");
}
try {
  await access(file);
} catch {
  usage("The file does not exist or cannot be read.");
}

function print(report: RestoreReport): void {
  if (report.refused === "not_empty") {
    console.error(
      `The database is not empty: ${report.relations ?? 0} relations. Restore only into an empty database with PostGIS.`,
    );
  } else if (report.refused === "server_too_old") {
    console.error(
      `The database runs PostgreSQL ${report.targetServerVersion}, older than the backup's ${report.backupServerVersion}. Restore into PostgreSQL ${report.backupServerVersion} or newer; for --container, update POSTGIS_IMAGE in scripts/lib/pg-restore.ts.`,
    );
  } else if (report.ok) {
    console.log(`Restored ${report.tables} tables.`);
  } else {
    console.error(`Restore failed: ${report.errorLines} error lines.`);
  }
}

try {
  if (container !== undefined) {
    const started = await startRestoreContainer(container);
    let report: RestoreReport | undefined;
    try {
      report = await restoreBackup(file, { kind: "container", name: started.name });
    } finally {
      // A failed restore leaves an empty container; remove it, so the same name can be used again.
      if (!report?.ok) await started.stop();
    }
    print(report);
    if (report.ok) {
      console.log(`Kept the container ${started.name}. Stop it with: docker rm -f ${started.name}`);
      console.log(`DATABASE_URL=${started.databaseUrl}`);
    }
    process.exit(report.ok ? 0 : 1);
  }

  const databaseUrl = process.env[urlEnv!];
  if (!databaseUrl) usage(`The environment variable ${urlEnv} is not set.`);
  const target: RestoreTarget = { kind: "url", databaseUrl };
  const report = await restoreBackup(file, target);
  print(report);
  process.exit(report.ok ? 0 : 1);
} catch (error) {
  // Our own errors name a step and an exit code only.
  console.error(`Restore failed: ${(error as Error).message}`);
  process.exit(1);
}
