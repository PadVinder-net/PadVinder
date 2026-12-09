import { spawn, spawnSync } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, beforeEach, expect, test } from "vitest";
import { startFakeS3 } from "../apps/worker/src/backup/fake-s3.ts";
import { runBackup } from "../apps/worker/src/backup/run-backup.ts";
import type { BackupSettings } from "../apps/worker/src/backup/settings.ts";
import { seed } from "../packages/db/src/seed.ts";
import { ensureRestoreImage } from "./lib/pg-restore.ts";
import {
  createTestDatabase,
  dockerPgClient,
  type TestDatabase,
} from "../packages/db/src/testing.ts";

const script = join(import.meta.dirname, "backup-restore-test.ts");
const hasAge = !spawnSync("age", ["--version"]).error;

let t: TestDatabase | undefined;
let s3: Awaited<ReturnType<typeof startFakeS3>> | undefined;
let identity: string;
let settings: BackupSettings;
let ownTmp: string | undefined;
const sharedTmpdir = process.env.TMPDIR;

function makeIdentity(): { identity: string; recipient: string } {
  const made = spawnSync("age-keygen", [], { encoding: "utf8" });
  if (made.status !== 0) throw new Error("age-keygen failed");
  const recipient = spawnSync("age-keygen", ["-y"], { input: made.stdout, encoding: "utf8" });
  if (recipient.status !== 0) throw new Error("age-keygen -y failed");
  return { identity: made.stdout, recipient: recipient.stdout.trim() };
}

beforeAll(async () => {
  if (!hasAge) return;
  // runBackup makes its folder in tmpdir(); run-backup.test.ts asserts that no such folder is
  // left there, so this file's backups go to a folder of their own.
  ownTmp = await mkdtemp(join(tmpdir(), "backup-restore-test-"));
  process.env.TMPDIR = ownTmp;
  // The script builds the restore image too; built here, its first build does not count
  // against a test's timeout.
  await ensureRestoreImage();
  t = await createTestDatabase();
  await seed(t.db);
  s3 = await startFakeS3();
  const made = makeIdentity();
  identity = made.identity;
  settings = {
    endpoint: s3.endpoint,
    region: "eu-test-001",
    bucket: "backup-bucket-test",
    accessKeyId: "key-id-test",
    secretAccessKey: "secret-test",
    ageRecipient: made.recipient,
  };
}, 900_000);

afterAll(async () => {
  await s3?.close();
  await t?.drop();
  if (sharedTmpdir === undefined) delete process.env.TMPDIR;
  else process.env.TMPDIR = sharedTmpdir;
  if (ownTmp) await rm(ownTmp, { recursive: true, force: true });
});

beforeEach((context) => {
  if (hasAge) {
    s3!.objects().clear();
    s3!.setStatus(200);
    return;
  }
  if (process.env.CI) throw new Error("age is not installed, and CI needs it");
  console.warn("age is not on the path: skipping the restore test script's tests");
  context.skip();
});

function backup(hoursAgo: number, reason: "nightly" | "deploy" = "nightly") {
  return runBackup({
    databaseUrl: t!.url,
    environment: "production",
    reason,
    settings,
    pgClient: dockerPgClient,
    now: () => new Date(Date.now() - hoursAgo * 3_600_000),
  });
}

function runScript(
  overrides: Record<string, string> = {},
): Promise<{ code: number | null; stdout: string; stderr: string }> {
  const env: Record<string, string> = {};
  for (const name of ["PATH", "HOME", "LANG", "TMPDIR", "DOCKER_HOST", "DOCKER_CONFIG"]) {
    const value = process.env[name];
    if (value !== undefined) env[name] = value;
  }
  Object.assign(env, {
    BACKUP_S3_ENDPOINT: settings.endpoint,
    BACKUP_S3_REGION: settings.region,
    BACKUP_S3_BUCKET: settings.bucket,
    BACKUP_S3_ACCESS_KEY_ID: settings.accessKeyId,
    BACKUP_S3_SECRET_ACCESS_KEY: settings.secretAccessKey,
    BACKUP_AGE_IDENTITY: identity,
    ...overrides,
  });
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [script], { env, stdio: ["ignore", "pipe", "pipe"] });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (chunk: Buffer) => (stdout += chunk.toString()));
    child.stderr.on("data", (chunk: Buffer) => (stderr += chunk.toString()));
    child.on("error", reject);
    child.on("close", (code) => resolve({ code, stdout, stderr }));
  });
}

function expectNothingPrivate(output: string, key: string): void {
  for (const secret of [
    settings.bucket,
    settings.endpoint,
    settings.accessKeyId,
    settings.secretAccessKey,
    settings.region,
    key,
    "production/",
    "AGE-SECRET-KEY",
    "Paddentrek Voorbeeldstad",
    "example.test",
  ]) {
    expect(output).not.toContain(secret);
  }
}

test("restores the newest nightly backup and passes", async () => {
  const nightly = await backup(1);
  await backup(0.5, "deploy");

  const run = await runScript();

  const lines = run.stdout.trimEnd().split("\n");
  expect(lines).toEqual([
    `Backup taken at: ${nightly.keyTime.replace(/^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z$/, "$1-$2-$3T$4:$5:$6Z")}`,
    `Backup size: ${nightly.sizeBytes} bytes`,
    expect.stringMatching(/^Restored tables: \d+$/),
    "pg_restore error lines: 0",
    "PASS",
  ]);
  expect(run.stderr).toBe("");
  expect(run.code).toBe(0);
  expectNothingPrivate(run.stdout, nightly.key);
}, 240_000);

test("a nightly backup of 27 hours ago fails", async () => {
  const nightly = await backup(27);

  const run = await runScript();

  const lines = run.stdout.trimEnd().split("\n");
  expect(lines.slice(-2)).toEqual(["Failed: no nightly backup in the last 26 hours", "FAIL"]);
  expect(run.code).toBe(1);
  expectNothingPrivate(run.stdout + run.stderr, nightly.key);
}, 240_000);

test("a wrong key prints only that decrypting failed", async () => {
  const nightly = await backup(1);

  const run = await runScript({ BACKUP_AGE_IDENTITY: makeIdentity().identity });

  expect(run.stdout.trimEnd().split("\n").slice(-2)).toEqual([
    "Failed: decrypting the backup failed",
    "FAIL",
  ]);
  expect(run.stderr).toBe("");
  expect(run.code).toBe(1);
  expectNothingPrivate(run.stdout, nightly.key);
}, 120_000);

test("a refused listing prints that listing failed, with only the S3 status and code", async () => {
  s3!.setStatus(403, "AccessDenied");

  const run = await runScript();

  expect(run.stdout.trimEnd().split("\n")).toEqual([
    "Backup taken at: none",
    "Failed: listing the backups failed (S3 status 403, AccessDenied)",
    "FAIL",
  ]);
  expect(run.stderr).toBe("");
  expect(run.code).toBe(1);
  expectNothingPrivate(run.stdout, "production/");
}, 60_000);

test("an S3 endpoint that does not answer prints only that", async () => {
  const run = await runScript({ BACKUP_S3_ENDPOINT: "http://127.0.0.1:9" });

  expect(run.stdout.trimEnd().split("\n")).toEqual([
    "Backup taken at: none",
    "Failed: listing the backups failed (no answer from S3)",
    "FAIL",
  ]);
  expect(run.code).toBe(1);
}, 60_000);

test("a missing setting prints only its name, never a value", async () => {
  const run = await runScript({ BACKUP_S3_BUCKET: "" });

  expect(run.stdout.trimEnd().split("\n")).toEqual([
    "Backup taken at: none",
    "Failed: a setting is missing: BACKUP_S3_BUCKET",
    "FAIL",
  ]);
  expect(run.code).toBe(1);
}, 60_000);
