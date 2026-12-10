import { expect, test, vi } from "vitest";
import { generateX25519Identity, identityToRecipient } from "age-encryption";
import { runBackupCommand } from "./backup-command";
import { BackupError, type runBackup } from "./run-backup";

const SECRET = "secret-test-value";

async function env(overrides: Record<string, string | undefined> = {}) {
  return {
    DATABASE_URL: "postgres://user:pw@localhost:5432/db",
    PADVINDER_ENVIRONMENT: "staging",
    BACKUP_S3_ENDPOINT: "https://s3.example.test",
    BACKUP_S3_REGION: "eu-test-001",
    BACKUP_S3_BUCKET: "backup-bucket-test",
    BACKUP_S3_ACCESS_KEY_ID: "key-id-test",
    BACKUP_S3_SECRET_ACCESS_KEY: SECRET,
    BACKUP_AGE_RECIPIENT: await identityToRecipient(await generateX25519Identity()),
    ...overrides,
  };
}

function harness(result?: Awaited<ReturnType<typeof runBackup>> | Error) {
  const out: string[] = [];
  const err: string[] = [];
  const run = vi.fn(async () => {
    if (result instanceof Error) throw result;
    return result ?? { key: "k", keyTime: "20270312T020000Z", sizeBytes: 1234, durationMs: 5 };
  });
  const checkIn = vi.fn((_event: { status: string }, ..._rest: unknown[]) => "check-in-id");
  return {
    out,
    err,
    run,
    checkIn,
    deps: { out: (l: string) => out.push(l), err: (l: string) => err.push(l), run, checkIn },
  };
}

test("--reason is required and must be one of three", async () => {
  for (const argv of [[], ["--reason", "weekly"], ["--reason", "deploy", "extra"], ["--reason"]]) {
    const h = harness();
    expect(await runBackupCommand(argv, await env(), h.deps)).toBe(2);
    expect(h.err.join("\n")).toContain("Usage:");
    expect(h.run).not.toHaveBeenCalled();
  }
});

test("missing settings name the variables, never a value", async () => {
  const h = harness();
  const code = await runBackupCommand(
    ["--reason", "manual"],
    await env({ BACKUP_S3_BUCKET: undefined, BACKUP_AGE_RECIPIENT: "age1pq1hybrid" }),
    h.deps,
  );
  expect(code).toBe(1);
  const text = h.err.join("\n");
  expect(h.err).toEqual([
    "Set these environment variables: BACKUP_S3_BUCKET",
    "These environment variables have a value that is not valid: BACKUP_AGE_RECIPIENT",
  ]);
  expect(text).not.toContain(SECRET);
  expect(text).not.toContain("age1pq1hybrid");
  expect(h.run).not.toHaveBeenCalled();
});

test("without any setting, all six names are listed", async () => {
  const h = harness();
  const code = await runBackupCommand(
    ["--reason", "manual"],
    { DATABASE_URL: "postgres://x", PADVINDER_ENVIRONMENT: "staging" },
    h.deps,
  );
  expect(code).toBe(1);
  expect(h.err).toHaveLength(1);
  expect(h.err[0]).toMatch(/^Set these environment variables: /);
  for (const name of [
    "BACKUP_S3_ENDPOINT",
    "BACKUP_S3_REGION",
    "BACKUP_S3_BUCKET",
    "BACKUP_S3_ACCESS_KEY_ID",
    "BACKUP_S3_SECRET_ACCESS_KEY",
    "BACKUP_AGE_RECIPIENT",
  ]) {
    expect(h.err[0]).toContain(name);
  }
});

test("a missing DATABASE_URL or PADVINDER_ENVIRONMENT is named", async () => {
  const h = harness();
  const code = await runBackupCommand(
    ["--reason", "manual"],
    await env({ DATABASE_URL: undefined, PADVINDER_ENVIRONMENT: "nowhere" }),
    h.deps,
  );
  expect(code).toBe(1);
  expect(h.err[0]).toContain("DATABASE_URL");
  expect(h.err[0]).toContain("PADVINDER_ENVIRONMENT");
});

test("success prints one line", async () => {
  const h = harness();
  expect(await runBackupCommand(["--reason", "deploy"], await env(), h.deps)).toBe(0);
  expect(h.out).toEqual(["Backup made: 20270312T020000Z, 1234 bytes"]);
  expect(h.run).toHaveBeenCalledWith(expect.objectContaining({ reason: "deploy" }));
});

test("nightly on production checks in; deploy and manual send none", async () => {
  const h = harness();
  const e = await env({ PADVINDER_ENVIRONMENT: "production" });
  await runBackupCommand(["--reason", "nightly"], e, h.deps);
  expect(h.checkIn.mock.calls.map((c) => c[0].status)).toEqual(["in_progress", "ok"]);
  for (const reason of ["deploy", "manual"]) {
    const g = harness();
    await runBackupCommand(["--reason", reason], e, g.deps);
    expect(g.checkIn).not.toHaveBeenCalled();
  }
  const s = harness();
  await runBackupCommand(["--reason", "nightly"], await env(), s.deps);
  expect(s.checkIn).not.toHaveBeenCalled();
});

test("a failed nightly on production closes the check-in with error", async () => {
  const h = harness(new BackupError("dump", { exitCode: 1 }));
  await runBackupCommand(
    ["--reason", "nightly"],
    await env({ PADVINDER_ENVIRONMENT: "production" }),
    h.deps,
  );
  expect(h.checkIn.mock.calls.map((c) => c[0].status)).toEqual(["in_progress", "error"]);
});

test("a failure prints the step only", async () => {
  const h = harness(new BackupError("upload", { s3Status: 403, s3Code: "AccessDenied" }));
  expect(await runBackupCommand(["--reason", "manual"], await env(), h.deps)).toBe(1);
  expect(h.err).toEqual(["Backup failed at upload (S3 status 403, AccessDenied)"]);
});

test("a failed dump names the exit code", async () => {
  const h = harness(new BackupError("dump", { exitCode: 2 }));
  await runBackupCommand(["--reason", "manual"], await env(), h.deps);
  expect(h.err).toEqual(["Backup failed at dump (exit code 2)"]);
});

test("an unknown error prints its kind, never its message", async () => {
  const error = new Error(`boom ${SECRET}`) as Error & { code: string; syscall: string };
  error.code = "ENOSPC";
  error.syscall = "mkdtemp";
  const h = harness(error);
  expect(await runBackupCommand(["--reason", "manual"], await env(), h.deps)).toBe(1);
  expect(h.err).toHaveLength(1);
  expect(h.err[0]).toMatch(
    /^Backup failed \(Error ENOSPC mkdtemp at backup-command\.test\.ts:\d+:\d+\)$/,
  );
  expect(h.err.join("")).not.toContain(SECRET);
  expect(h.err.join("")).not.toContain("boom");
});
