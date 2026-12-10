import { serverMajorVersion } from "@padvinder/db";
import { createTestDatabase, dockerPgClient, type TestDatabase } from "@padvinder/db/testing";
import { createTestLogger } from "@padvinder/logging/testing";
import type { CheckIn } from "@padvinder/monitoring";
import pg from "pg";
import { PgBoss } from "pg-boss";
import { afterAll, afterEach, beforeAll, expect, test } from "vitest";
import { BackupError, type PgClient } from "../backup/run-backup";
import type { BackupSettings } from "../backup/settings";
import {
  BACKUP_MONITOR_CONFIG,
  BACKUP_QUEUE,
  checkPgDump,
  createBackupCheckIns,
  registerDatabaseBackupJob,
} from "./database-backup";

let t: TestDatabase | undefined;
let boss: PgBoss;

const settings: BackupSettings = {
  endpoint: "https://s3.example.test",
  region: "test-region-1",
  bucket: "backup-bucket-test",
  accessKeyId: "key-id-test",
  secretAccessKey: "secret-test-value",
  ageRecipient: "age1qqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqq",
};

beforeAll(async () => {
  t = await createTestDatabase();
  boss = new PgBoss(t.url);
  boss.on("error", (error) => console.error(error));
  await boss.start();
});
afterEach(async () => {
  await boss.offWork(BACKUP_QUEUE);
  await boss.deleteAllJobs(BACKUP_QUEUE);
});
afterAll(async () => {
  await boss?.stop({ graceful: false, timeout: 5_000 });
  await t?.drop();
});

const fakeResult = { key: "k", keyTime: "20270301T020000Z", sizeBytes: 1234, durationMs: 56 };

test("registers the queue with its options and schedule", async () => {
  const { logger } = createTestLogger();
  const deps = {
    databaseUrl: t!.url,
    environment: "staging",
    settings,
    logger,
    run: async () => fakeResult,
  } as const;
  await registerDatabaseBackupJob(boss, deps);
  const schedules = (await boss.getSchedules()).filter((s) => s.name === BACKUP_QUEUE);
  expect(schedules).toHaveLength(1);
  expect(schedules[0]).toMatchObject({ cron: "0 3 * * *", timezone: "Europe/Amsterdam" });
  expect(await boss.getQueue(BACKUP_QUEUE)).toMatchObject({
    policy: "exclusive",
    retryLimit: 1,
    retryDelay: 900,
  });
});

test("a second job is not created while one is active", async () => {
  const { logger } = createTestLogger();
  let release!: () => void;
  const gate = new Promise<void>((resolve) => (release = resolve));
  let started = false;
  await registerDatabaseBackupJob(boss, {
    databaseUrl: t!.url,
    environment: "staging",
    settings,
    logger,
    run: async () => {
      started = true;
      await gate;
      return fakeResult;
    },
  });
  const id = await boss.send(BACKUP_QUEUE);
  expect(id).not.toBeNull();
  await expect.poll(() => started, { timeout: 10_000 }).toBe(true);
  expect(await boss.send(BACKUP_QUEUE)).toBeNull();
  release();
  await expect
    .poll(async () => (await boss.getJobById(BACKUP_QUEUE, id!))?.state, { timeout: 10_000 })
    .toBe("completed");
});

test("a successful run logs info with the key time, size and duration", async () => {
  const { logger, entries, text } = createTestLogger();
  await registerDatabaseBackupJob(boss, {
    databaseUrl: t!.url,
    environment: "staging",
    settings,
    logger,
    run: async () => fakeResult,
  });
  await boss.send(BACKUP_QUEUE);
  await expect
    .poll(() => entries().some((e) => e.msg === "Backup made"), { timeout: 10_000 })
    .toBe(true);
  expect(entries().find((e) => e.msg === "Backup made")).toMatchObject({
    level: "info",
    keyTime: "20270301T020000Z",
    sizeBytes: 1234,
    durationMs: 56,
    reason: "nightly",
  });
  const logged = text();
  for (const value of Object.values(settings)) expect(logged).not.toContain(value);
  expect(logged).not.toContain(new URL(t!.url).password || "no-password");
});

test("a failed run logs error with the step and is retried once", async () => {
  const { logger, entries, text } = createTestLogger();
  await registerDatabaseBackupJob(boss, {
    databaseUrl: t!.url,
    environment: "staging",
    settings,
    logger,
    run: async () => {
      throw new BackupError("upload", { s3Status: 403, s3Code: "AccessDenied" });
    },
  });
  const before = Date.now();
  const id = await boss.send(BACKUP_QUEUE);
  await expect
    .poll(async () => (await boss.getJobById(BACKUP_QUEUE, id!))?.state, { timeout: 10_000 })
    .toBe("retry");
  const failures = entries().filter((e) => e.msg === "Backup failed");
  expect(failures).toHaveLength(1);
  expect(failures[0]).toMatchObject({
    level: "error",
    step: "upload",
    s3Status: 403,
    s3Code: "AccessDenied",
  });
  const job = await boss.getJobById(BACKUP_QUEUE, id!);
  const delay = job!.startAfter.getTime() - before;
  expect(delay).toBeGreaterThan(890_000);
  expect(delay).toBeLessThan(910_000);
  expect(text()).not.toContain("backup-bucket-test");
});

test("an error that is not a BackupError logs its kind, never its message", async () => {
  const { logger, entries, text } = createTestLogger();
  await registerDatabaseBackupJob(boss, {
    databaseUrl: t!.url,
    environment: "staging",
    settings,
    logger,
    run: async () => {
      const error = new Error(`EACCES: permission denied, mkdtemp '${t!.url}'`) as Error & {
        code: string;
        syscall: string;
      };
      error.code = "EACCES";
      error.syscall = "mkdtemp";
      throw error;
    },
  });
  await boss.send(BACKUP_QUEUE);
  await expect
    .poll(() => entries().some((e) => e.msg === "Backup failed"), { timeout: 10_000 })
    .toBe(true);
  const failure = entries().find((e) => e.msg === "Backup failed");
  expect(failure).toMatchObject({
    level: "error",
    step: "unknown",
    errorName: "Error",
    errorCode: "EACCES",
    errorSyscall: "mkdtemp",
  });
  expect((failure as { errorFrames: string[] }).errorFrames[0]).toMatch(
    /^database-backup\.test\.ts:\d+:\d+$/,
  );
  expect(text()).not.toContain("permission denied");
  expect(text()).not.toContain(t!.url);
});

test("on production a failed first attempt sends only in_progress, a failed retry sends error", async () => {
  const { logger } = createTestLogger();
  const r = recorder();
  let runs = 0;
  await registerDatabaseBackupJob(boss, {
    databaseUrl: t!.url,
    environment: "production",
    settings,
    logger,
    checkIn: r.checkIn,
    run: async () => {
      runs += 1;
      throw new BackupError("dump", { exitCode: 1 });
    },
  });
  const id = await boss.send(BACKUP_QUEUE);
  await expect
    .poll(async () => (await boss.getJobById(BACKUP_QUEUE, id!))?.state, { timeout: 10_000 })
    .toBe("retry");
  expect(r.calls.map((c) => c.checkIn.status)).toEqual(["in_progress"]);

  const client = new pg.Client({ connectionString: t!.url });
  await client.connect();
  try {
    await client.query("update pgboss.job set start_after = now() where id = $1", [id]);
  } finally {
    await client.end();
  }
  await expect.poll(() => runs, { timeout: 15_000 }).toBe(2);
  await expect.poll(() => r.calls.length, { timeout: 10_000 }).toBe(2);
  expect(r.calls[1]!.checkIn).toMatchObject({ checkInId: "id-1", status: "error" });
});

function recorder() {
  const calls: Array<{ checkIn: Record<string, unknown>; config: unknown }> = [];
  let n = 0;
  const checkIn = (c: CheckIn, config?: unknown) => {
    calls.push({ checkIn: { ...c }, config });
    return (c as { checkInId?: string }).checkInId ?? `id-${++n}`;
  };
  return { calls, checkIn };
}

test("check-ins: a first attempt that succeeds opens and closes one", () => {
  const r = recorder();
  const c = createBackupCheckIns("production", r.checkIn);
  c.started("job-1");
  c.finished("job-1", "ok", 12);
  expect(r.calls).toHaveLength(2);
  expect(r.calls[0]).toMatchObject({
    checkIn: { monitorSlug: "database-backup", status: "in_progress" },
    config: BACKUP_MONITOR_CONFIG,
  });
  expect(r.calls[1]!.checkIn).toMatchObject({
    checkInId: "id-1",
    status: "ok",
    duration: 12,
  });
});

test("check-ins: a failure with a retry left sends only in_progress, the retry closes it", () => {
  const r = recorder();
  const c = createBackupCheckIns("production", r.checkIn);
  c.started("job-1");
  expect(r.calls).toHaveLength(1);
  c.started("job-1");
  expect(r.calls).toHaveLength(1);
  c.finished("job-1", "ok", 3);
  expect(r.calls[1]!.checkIn).toMatchObject({ checkInId: "id-1", status: "ok" });

  c.started("job-2");
  c.started("job-2");
  c.finished("job-2", "error", 4);
  expect(r.calls.at(-1)!.checkIn).toMatchObject({ checkInId: "id-2", status: "error" });
});

test("check-ins: a retry without a remembered ID opens a new one", () => {
  const r = recorder();
  const c = createBackupCheckIns("production", r.checkIn);
  c.started("job-9");
  c.finished("job-9", "error", 1);
  expect(r.calls.map((x) => x.checkIn.status)).toEqual(["in_progress", "error"]);
  expect(r.calls[1]!.checkIn.checkInId).toBe("id-1");
});

test("check-ins: staging records nothing", () => {
  const r = recorder();
  const c = createBackupCheckIns("staging", r.checkIn);
  c.started("job-1");
  c.finished("job-1", "ok", 1);
  expect(r.calls).toEqual([]);
});

const printing =
  (text: string): PgClient =>
  () => ({
    file: process.execPath,
    args: ["-e", `console.log(${JSON.stringify(text)})`],
    env: {},
  });

test("checkPgDump logs the version when pg_dump is new enough", async () => {
  const { logger, entries } = createTestLogger();
  const major = await serverMajorVersion(t!.db);
  await checkPgDump({
    db: t!.db,
    logger,
    pgClient: printing(`pg_dump (PostgreSQL) ${major}.4`),
  });
  expect(entries()).toContainEqual(
    expect.objectContaining({ level: "info", msg: "pg_dump found", pgDumpVersion: `${major}.4` }),
  );
});

test("checkPgDump logs an error when pg_dump is older than the server", async () => {
  const { logger, entries } = createTestLogger();
  await checkPgDump({ db: t!.db, logger, pgClient: printing("pg_dump (PostgreSQL) 15.14") });
  expect(entries()).toContainEqual(
    expect.objectContaining({ level: "error", msg: "pg_dump is older than the database server" }),
  );
});

test("checkPgDump logs an error, without stderr, when pg_dump cannot compress the backup", async () => {
  const { logger, entries } = createTestLogger();
  const major = await serverMajorVersion(t!.db);
  const stderr =
    "pg_dump: error: invalid compression specification: this build does not support compression with GZIP";
  await checkPgDump({
    db: t!.db,
    logger,
    pgClient: (_program, args) => ({
      file: process.execPath,
      args: [
        "-e",
        args.includes("--version")
          ? `console.log("pg_dump (PostgreSQL) ${major}.4")`
          : `console.error(${JSON.stringify(stderr)}); process.exit(1)`,
      ],
      env: {},
    }),
  });
  expect(entries()).toContainEqual(
    expect.objectContaining({ level: "error", msg: "pg_dump cannot compress the backup" }),
  );
  expect(entries().some((entry) => entry.level === "info")).toBe(false);
  expect(JSON.stringify(entries())).not.toContain("does not support");
});

test("checkPgDump accepts a real pg_dump 18 with the backup's options", async () => {
  const { logger, entries } = createTestLogger();
  await checkPgDump({ db: t!.db, logger, pgClient: dockerPgClient });
  expect(entries()).toContainEqual(
    expect.objectContaining({ level: "info", msg: "pg_dump found" }),
  );
});

test("checkPgDump logs an error when pg_dump is missing", async () => {
  const { logger, entries } = createTestLogger();
  await checkPgDump({
    db: t!.db,
    logger,
    pgClient: () => ({ file: "pg_dump-does-not-exist", args: [], env: {} }),
  });
  expect(entries()).toContainEqual(
    expect.objectContaining({ level: "error", msg: "pg_dump is missing" }),
  );
});
