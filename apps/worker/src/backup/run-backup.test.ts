import { spawnSync } from "node:child_process";
import { mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createOrganization } from "@padvinder/db";
import {
  createEmptyPostgisDatabase,
  createTestDatabase,
  dockerPgClient,
  restoreDumpInto,
  type TestDatabase,
} from "@padvinder/db/testing";
import pg from "pg";
import { Decrypter, generateX25519Identity, identityToRecipient } from "age-encryption";
import { afterAll, beforeAll, expect, test } from "vitest";
import { startFakeS3 } from "./fake-s3";
import { pgEnvFromUrl } from "./pg-env";
import { BackupError, localPgClient, runBackup } from "./run-backup";
import type { BackupSettings } from "./settings";

let t: TestDatabase | undefined;
let s3: Awaited<ReturnType<typeof startFakeS3>>;
let identity: string;
let settings: BackupSettings;
const system = { kind: "system" as const, label: "test" };

beforeAll(async () => {
  t = await createTestDatabase();
  s3 = await startFakeS3();
  identity = await generateX25519Identity();
  settings = {
    endpoint: s3.endpoint,
    region: "eu-test-001",
    bucket: "backup-bucket-test",
    accessKeyId: "key-id-test",
    secretAccessKey: "secret-test",
    ageRecipient: await identityToRecipient(identity),
  };
});

afterAll(async () => {
  await s3?.close();
  await t?.drop();
});

const NOW = () => new Date("2027-03-12T02:00:00Z");
const KEY = "backup-bucket-test/staging/20270312T020000Z-manual.dump.age";

async function tempDirs(): Promise<string[]> {
  return (await readdir(tmpdir())).filter((name) => name.startsWith("padvinder-backup-"));
}

function run(overrides: Partial<Parameters<typeof runBackup>[0]> = {}) {
  return runBackup({
    databaseUrl: t!.url,
    environment: "staging",
    reason: "manual",
    settings,
    pgClient: dockerPgClient,
    now: NOW,
    ...overrides,
  });
}

test("a run uploads one object that decrypts and restores to the same rows", async () => {
  await createOrganization(t!.db, { name: "Back-up Org", adminEmail: "a@example.test" }, system);
  s3.objects().clear();
  const result = await run();
  expect([...s3.objects().keys()]).toEqual([KEY]);
  const body = s3.objects().get(KEY)!.body;
  expect(result.key).toBe(KEY.replace("backup-bucket-test/", ""));
  expect(result.keyTime).toBe("20270312T020000Z");
  expect(result.sizeBytes).toBe(body.length);

  const decrypter = new Decrypter();
  decrypter.addIdentity(identity);
  const dump = await decrypter.decrypt(new Uint8Array(body));
  expect(Buffer.from(dump.subarray(0, 5)).toString()).toBe("PGDMP");

  const empty = await createEmptyPostgisDatabase();
  const client = new pg.Client({ connectionString: empty.url });
  try {
    await restoreDumpInto(empty.url, dump);
    await client.connect();
    const restored = await client.query("select id, name from organizations order by id");
    const original = await t!.pool.query("select id, name from organizations order by id");
    expect(restored.rows.length).toBeGreaterThan(0);
    expect(restored.rows).toEqual(original.rows);
  } finally {
    await client.end().catch(() => undefined);
    await empty.drop();
  }
}, 120_000);

test("the age program opens it", async () => {
  if (spawnSync("age", ["--version"]).error) {
    if (process.env.CI) throw new Error("age is not installed, and CI needs it");
    console.warn("age is not on the path: skipping the age program test");
    return;
  }
  s3.objects().clear();
  await run();
  const dir = await mkdtemp(join(tmpdir(), "age-test-"));
  try {
    const identityFile = join(dir, "identity.txt");
    await writeFile(identityFile, `${identity}\n`, { mode: 0o600 });
    const result = spawnSync("age", ["--decrypt", "--identity", identityFile], {
      input: s3.objects().get(KEY)!.body,
      maxBuffer: 256 * 1024 * 1024,
    });
    expect(result.status).toBe(0);
    expect(result.stdout.subarray(0, 5).toString()).toBe("PGDMP");
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}, 120_000);

test("a failing pg_dump uploads nothing and leaves no file", async () => {
  s3.objects().clear();
  const before = await tempDirs();
  const url = new URL(t!.url);
  url.password = "wrong-password";
  const error = await run({ databaseUrl: url.toString() }).catch((e: unknown) => e);
  expect(error).toBeInstanceOf(BackupError);
  expect((error as BackupError).step).toBe("dump");
  expect((error as BackupError).exitCode).not.toBe(0);
  expect((error as BackupError).exitCode).not.toBeNull();
  expect(s3.objects().size).toBe(0);
  expect(await tempDirs()).toEqual(before);
}, 120_000);

test("a failing encryption stops pg_dump and uploads nothing", async () => {
  s3.objects().clear();
  const before = await tempDirs();
  const error = await run({ settings: { ...settings, ageRecipient: "not-a-recipient" } }).catch(
    (e: unknown) => e,
  );
  expect(error).toBeInstanceOf(BackupError);
  expect((error as BackupError).step).toBe("encrypt");
  expect(s3.objects().size).toBe(0);
  expect(await tempDirs()).toEqual(before);
}, 60_000);

test("a refused upload is step upload", async () => {
  s3.objects().clear();
  const before = await tempDirs();
  s3.setStatus(403, "AccessDenied");
  try {
    const error = await run().catch((e: unknown) => e);
    expect(error).toBeInstanceOf(BackupError);
    expect(error).toMatchObject({ step: "upload", s3Status: 403, s3Code: "AccessDenied" });
  } finally {
    s3.setStatus(200);
  }
  expect(await tempDirs()).toEqual(before);
}, 120_000);

test("pgEnvFromUrl decodes the parts", () => {
  expect(
    pgEnvFromUrl("postgres://us%40er:p%40ss@db.example.test:5433/name?sslmode=require"),
  ).toEqual({
    PGHOST: "db.example.test",
    PGPORT: "5433",
    PGUSER: "us@er",
    PGPASSWORD: "p@ss",
    PGDATABASE: "name",
    PGSSLMODE: "require",
  });
});

test("localPgClient passes only PATH, HOME, LANG and the pg variables", () => {
  const pgEnv = pgEnvFromUrl("postgres://us:secret-pw@db.example.test/name");
  const command = localPgClient("pg_dump", ["--format=custom"], pgEnv);
  const allowed = new Set(["PATH", "HOME", "LANG", ...Object.keys(pgEnv)]);
  expect(Object.keys(command.env).every((name) => allowed.has(name))).toBe(true);
  expect(command.env.PGPASSWORD).toBe("secret-pw");
  expect(command.args.join(" ")).not.toContain("secret-pw");
});

test("an aborted run ends a hung pg_dump, uploads nothing and removes its directory", async () => {
  s3.objects().clear();
  const before = await tempDirs();
  const marker = `padvinder-hang-${Date.now()}`;
  const controller = new AbortController();
  setTimeout(() => controller.abort(), 200);
  const started = Date.now();
  const error = await run({
    signal: controller.signal,
    pgClient: (_program, _args, pgEnv) => ({
      file: process.execPath,
      args: ["-e", "setTimeout(() => {}, 600000)", marker],
      env: { PATH: process.env.PATH ?? "", ...pgEnv },
    }),
  }).catch((e: unknown) => e);
  expect(error).toBeInstanceOf(BackupError);
  expect((error as BackupError).step).toBe("dump");
  expect(Date.now() - started).toBeLessThan(10_000);
  expect(Date.now() - started).toBeGreaterThanOrEqual(150);
  expect(spawnSync("pgrep", ["-f", marker]).status).toBe(1);
  expect(s3.objects().size).toBe(0);
  expect(await tempDirs()).toEqual(before);
}, 30_000);
