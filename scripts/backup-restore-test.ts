// The weekly restore test: restores the newest nightly backup of production into a fresh PostGIS
// container and checks it. Run by `.github/workflows/backup-restore-test.yml`; exit 0 on pass.
//
// Its log is public. It prints only the lines of `formatReport`: never a bucket name, endpoint,
// key, row, setting, or the output of `age`, `pg_restore` or `psql`. A step that throws prints a
// fixed message, never the error. Nothing of the restored database leaves the machine.
//
// Reads BACKUP_S3_ENDPOINT, BACKUP_S3_REGION, BACKUP_S3_BUCKET, BACKUP_S3_ACCESS_KEY_ID,
// BACKUP_S3_SECRET_ACCESS_KEY (a read-only key) and BACKUP_AGE_IDENTITY (the private key).
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { getObject, listObjects, S3Error, type S3Target } from "../apps/worker/src/backup/s3.ts";
import {
  evaluateRestore,
  formatReport,
  newestNightly,
  RESTORE_FAILURES,
  RUN_STEP_FAILURES,
  type NightlyBackup,
  type RunStep,
} from "./lib/backup-restore-check.ts";
import {
  ensureRestoreImage,
  queryCount,
  queryRows,
  restoreBackup,
  startRestoreContainer,
  type RestoreReport,
  type RestoreTarget,
} from "./lib/pg-restore.ts";

const ENVIRONMENT = "production";
const SETTINGS = [
  "BACKUP_S3_ENDPOINT",
  "BACKUP_S3_REGION",
  "BACKUP_S3_BUCKET",
  "BACKUP_S3_ACCESS_KEY_ID",
  "BACKUP_S3_SECRET_ACCESS_KEY",
  "BACKUP_AGE_IDENTITY",
] as const;
const MIGRATIONS_DIR = join(import.meta.dirname, "../packages/db/drizzle");

class StepFailed extends Error {
  readonly step: RunStep;
  readonly s3: string | null;
  constructor(step: RunStep, s3: string | null) {
    super(step);
    this.step = step;
    this.s3 = s3;
  }
}

/**
 * Runs `fn`; any error becomes the step's fixed failure, without its detail. An S3 failure adds
 * only its HTTP status and S3 error code (`S3Error` keeps the code to letters, digits and `_.-`),
 * so a refused key can be told from a wrong setting without the log showing a URL or the bucket.
 */
async function step<T>(name: RunStep, fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (error) {
    throw new StepFailed(name, error instanceof S3Error ? s3Detail(error) : null);
  }
}

function s3Detail(error: S3Error): string {
  if (error.status === null) return "no answer from S3";
  return error.code === null
    ? `S3 status ${error.status}`
    : `S3 status ${error.status}, ${error.code}`;
}

/** `age` decrypts with the identity from a mode-600 file; its output is never read. */
function decrypt(identityFile: string, input: string, output: string): Promise<void> {
  const env: Record<string, string> = {};
  for (const name of ["PATH", "HOME", "LANG"]) {
    const value = process.env[name];
    if (value !== undefined) env[name] = value;
  }
  return new Promise((resolve, reject) => {
    const child = spawn(
      "age",
      ["--decrypt", "--identity", identityFile, "--output", output, input],
      {
        env,
        stdio: "ignore",
      },
    );
    child.on("error", reject);
    child.on("close", (code) => (code === 0 ? resolve() : reject(new Error("age failed"))));
  });
}

async function repositoryMigrations(): Promise<string[]> {
  const entries = await readdir(MIGRATIONS_DIR, { withFileTypes: true });
  return entries
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort();
}

async function readRestored(target: RestoreTarget) {
  const backupMigrations = await queryRows(
    target,
    "select name from drizzle.__drizzle_migrations order by id",
  );
  const count = (table: string) => queryCount(target, `select count(*) from ${table}`);
  return {
    backupMigrations,
    counts: {
      organizations: await count("organizations"),
      users: await count("users"),
      species: await count("species"),
    },
  };
}

type Outcome = {
  newest: NightlyBackup | null;
  restore: RestoreReport | null;
  result: { ok: boolean; failures: string[] };
};

async function run(): Promise<Outcome> {
  const missing = SETTINGS.filter((name) => !process.env[name]);
  if (missing.length > 0) {
    const failures = missing.map((name) => `${RUN_STEP_FAILURES.settings}: ${name}`);
    return { newest: null, restore: null, result: { ok: false, failures } };
  }
  const s3: S3Target = {
    endpoint: process.env.BACKUP_S3_ENDPOINT!,
    region: process.env.BACKUP_S3_REGION!,
    bucket: process.env.BACKUP_S3_BUCKET!,
    accessKeyId: process.env.BACKUP_S3_ACCESS_KEY_ID!,
    secretAccessKey: process.env.BACKUP_S3_SECRET_ACCESS_KEY!,
  };

  let newest: NightlyBackup | null = null;
  let restore: RestoreReport | null = null;
  // RUNNER_TEMP on GitHub's runner (emptied after each job); mkdtemp makes the directory mode 700.
  const dir = await mkdtemp(join(process.env.RUNNER_TEMP || tmpdir(), "padvinder-restore-test-"));
  let container: Awaited<ReturnType<typeof startRestoreContainer>> | undefined;
  try {
    newest = await step("list", async () =>
      newestNightly(await listObjects(s3, `${ENVIRONMENT}/`), ENVIRONMENT),
    );
    if (newest === null) {
      const failures = [RESTORE_FAILURES.noRecentNightly];
      return { newest, restore, result: { ok: false, failures } };
    }
    const nightly = newest;

    const encrypted = join(dir, "backup.dump.age");
    const dump = join(dir, "backup.dump");
    const identityFile = join(dir, "identity.txt");
    await step("download", () => getObject(s3, nightly.key, encrypted));
    await step("decrypt", async () => {
      await writeFile(identityFile, `${process.env.BACKUP_AGE_IDENTITY!.trim()}\n`, {
        mode: 0o600,
      });
      try {
        await decrypt(identityFile, encrypted, dump);
      } finally {
        await rm(identityFile, { force: true });
        await rm(encrypted, { force: true });
      }
    });

    const name = `padvinder-restore-test-${randomBytes(4).toString("hex")}`;
    const target: RestoreTarget = { kind: "container", name };
    await step("image", ensureRestoreImage);
    container = await step("restore", () => startRestoreContainer(name));
    restore = await step("restore", () => restoreBackup(dump, target));
    // The finally removes the directory anyway; this only frees the disk early.
    await rm(dump, { force: true }).catch(() => undefined);

    const restored = restore.ok
      ? await step("read", () => readRestored(target))
      : { backupMigrations: [], counts: { organizations: 0, users: 0, species: 0 } };
    const result = evaluateRestore({
      newest: nightly,
      now: new Date(),
      restore,
      repositoryMigrations: await step("read", repositoryMigrations),
      ...restored,
    });
    return { newest, restore, result };
  } catch (error) {
    const failure =
      error instanceof StepFailed
        ? `${RUN_STEP_FAILURES[error.step]}${error.s3 === null ? "" : ` (${error.s3})`}`
        : RUN_STEP_FAILURES.restore;
    return { newest, restore, result: { ok: false, failures: [failure] } };
  } finally {
    await container?.stop().catch(() => undefined);
    await rm(dir, { recursive: true, force: true }).catch(() => undefined);
  }
}

let outcome: Outcome;
try {
  outcome = await run();
} catch {
  // Only `mkdtemp` can throw here; still nothing but a fixed line.
  outcome = {
    newest: null,
    restore: null,
    result: { ok: false, failures: [RUN_STEP_FAILURES.download] },
  };
}
for (const line of formatReport(outcome)) console.log(line);
// Not process.exit(): it can cut off stdout to a pipe.
process.exitCode = outcome.result.ok ? 0 : 1;
