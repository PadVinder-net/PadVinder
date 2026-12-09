import { execFile, spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { createWriteStream } from "node:fs";
import { mkdtemp, mkdir, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pipeline } from "node:stream/promises";
import { promisify } from "node:util";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { pgEnvFromUrl } from "../../apps/worker/src/backup/pg-env.ts";
import { PG_DUMP_ARGS } from "../../apps/worker/src/backup/run-backup.ts";
import { createOrganization } from "../../packages/db/src/admin.ts";
import {
  createEmptyPostgisDatabase,
  createTestDatabase,
  dockerPgClient,
  type TestDatabase,
} from "../../packages/db/src/testing.ts";
import {
  buildImage,
  dumpedFromVersion,
  ensureRestoreImage,
  filterRestoreList,
  formatVersion,
  isOlderVersion,
  POSTGIS_IMAGE,
  restoreBackup,
  restoredTableCount,
  serverVersion,
  startRestoreContainer,
  versionFromNum,
} from "./pg-restore.ts";

type Container = Awaited<ReturnType<typeof startRestoreContainer>>;

const root = join(import.meta.dirname, "../..");
const system = { kind: "system" as const, label: "test" };

let workDir: string;
let source: TestDatabase | undefined;
let withEventTrigger: TestDatabase | undefined;
let sourceDump: string;
let eventTriggerDump: string;
let organizationId: string;
const containers: Container[] = [];

async function dump(databaseUrl: string, file: string): Promise<void> {
  const command = dockerPgClient("pg_dump", PG_DUMP_ARGS, pgEnvFromUrl(databaseUrl));
  const child = spawn(command.file, command.args, {
    env: command.env,
    stdio: ["ignore", "pipe", "ignore"],
  });
  const exited = new Promise<number | null>((resolve, reject) => {
    child.on("error", reject);
    child.on("close", resolve);
  });
  await pipeline(child.stdout, createWriteStream(file));
  expect(await exited).toBe(0);
}

function containerName(): string {
  return `padvinder-restore-test-${randomBytes(4).toString("hex")}`;
}

async function container(image?: string): Promise<Container> {
  const started = await startRestoreContainer(containerName(), image);
  containers.push(started);
  return started;
}

async function query<T extends pg.QueryResultRow>(url: string, text: string): Promise<T[]> {
  const client = new pg.Client({ connectionString: url });
  await client.connect();
  try {
    return (await client.query<T>(text)).rows;
  } finally {
    await client.end();
  }
}

beforeAll(async () => {
  workDir = await mkdtemp(join(tmpdir(), "padvinder-restore-test-"));
  await ensureRestoreImage();
  source = await createTestDatabase();
  ({ id: organizationId } = await createOrganization(
    source.db,
    { name: "Terugzet Org", adminEmail: "restore@example.test" },
    system,
  ));
  sourceDump = join(workDir, "source.dump");
  await dump(source.url, sourceDump);

  withEventTrigger = await createTestDatabase();
  await withEventTrigger.pool.query(
    "create function restore_test_noop() returns event_trigger language plpgsql as $$ begin end $$",
  );
  await withEventTrigger.pool.query(
    "create event trigger restore_test_noop on ddl_command_start execute function restore_test_noop()",
  );
  eventTriggerDump = join(workDir, "event-trigger.dump");
  await dump(withEventTrigger.url, eventTriggerDump);
  // The first build of the restore image downloads the base image and PostGIS: minutes.
}, 900_000);

afterAll(async () => {
  await Promise.allSettled(containers.map((started) => started.stop()));
  await source?.drop();
  await withEventTrigger?.drop();
  if (workDir) await rm(workDir, { recursive: true, force: true });
});

test("filterRestoreList marks out only the extension's entries", () => {
  const list = [
    ";",
    "; Archive created at 2027-03-12 02:00:00 UTC",
    ";",
    "2; 3079 16385 EXTENSION - postgis ",
    "5980; 0 0 COMMENT - EXTENSION postgis ",
    "230; 1259 16400 TABLE public organizations padvinder",
    "5900; 0 16400 TABLE DATA public organizations padvinder",
    "4262; 0 15434309 TABLE DATA public spatial_ref_sys padvinder",
    "",
  ].join("\n");
  const lines = filterRestoreList(list).split("\n");
  expect(lines[3]).toBe(";2; 3079 16385 EXTENSION - postgis ");
  expect(lines[4]).toBe(";5980; 0 0 COMMENT - EXTENSION postgis ");
  expect(lines[5]).toBe("230; 1259 16400 TABLE public organizations padvinder");
  expect(lines[6]).toBe("5900; 0 16400 TABLE DATA public organizations padvinder");
  expect(lines[7]).toBe(";4262; 0 15434309 TABLE DATA public spatial_ref_sys padvinder");
  expect(lines.slice(0, 3)).toEqual([";", "; Archive created at 2027-03-12 02:00:00 UTC", ";"]);
});

test("restores into an empty container as a user without superuser rights", async () => {
  const target = await container();
  const [restorer] = await query<{ rolsuper: boolean }>(
    target.databaseUrl,
    "select rolsuper from pg_roles where rolname = current_user",
  );
  expect(restorer?.rolsuper).toBe(false);

  const report = await restoreBackup(sourceDump, { kind: "container", name: target.name });

  expect(report).toEqual({ ok: true, tables: expect.any(Number), errorLines: 0 });
  expect(report.tables).toBe(await restoredTableCount({ kind: "url", databaseUrl: source!.url }));
  expect(report.tables).toBeGreaterThan(10);
  const organizations = await query<{ name: string }>(
    target.databaseUrl,
    `select name from organizations where id = '${organizationId}'`,
  );
  expect(organizations).toEqual([{ name: "Terugzet Org" }]);
  const migrations = await query<{ count: string }>(
    target.databaseUrl,
    "select count(*) from drizzle.__drizzle_migrations",
  );
  const folders = await readdir(join(root, "packages/db/drizzle"));
  expect(Number(migrations[0]?.count)).toBe(folders.length);
}, 180_000);

test("refuses a database that is not empty", async () => {
  const target = await container();
  const first = await restoreBackup(sourceDump, { kind: "container", name: target.name });
  expect(first.ok).toBe(true);
  const before = await query(target.databaseUrl, "select id, name from organizations order by id");

  const second = await restoreBackup(sourceDump, { kind: "container", name: target.name });

  expect(second).toMatchObject({ ok: false, refused: "not_empty", errorLines: 0 });
  expect(second.relations).toBeGreaterThan(0);
  expect(await query(target.databaseUrl, "select id, name from organizations order by id")).toEqual(
    before,
  );
}, 180_000);

test("a failing entry restores nothing and prints only a count", async () => {
  const target = await container();

  const report = await restoreBackup(eventTriggerDump, { kind: "container", name: target.name });

  expect(report.ok).toBe(false);
  expect(report.refused).toBeUndefined();
  expect(report.errorLines).toBeGreaterThanOrEqual(1);
  expect(report.tables).toBe(0);
  expect(await restoredTableCount({ kind: "container", name: target.name })).toBe(0);
  const text = JSON.stringify(report);
  expect(text).toMatch(/^[{}":,a-zA-Z0-9]*$/);
  expect(text).not.toMatch(/event|trigger|create|organizations|superuser|error:/i);
}, 180_000);

test("restores into a database given by its URL", async () => {
  const empty = await createEmptyPostgisDatabase();
  try {
    const report = await restoreBackup(sourceDump, { kind: "url", databaseUrl: empty.url });
    expect(report).toEqual({ ok: true, tables: expect.any(Number), errorLines: 0 });
    expect(report.tables).toBe(await restoredTableCount({ kind: "url", databaseUrl: source!.url }));
  } finally {
    await empty.drop();
  }
}, 180_000);

test("dumpedFromVersion reads the server version from the list's header", () => {
  const header = (line: string) =>
    [
      ";",
      "; Archive created at 2027-03-12 02:00:00 UTC",
      ";     Format: CUSTOM",
      line,
      ";     Dumped by pg_dump version: 18.6",
      ";",
      "230; 1259 16400 TABLE public organizations padvinder",
    ].join("\n");
  expect(dumpedFromVersion(header(";     Dumped from database version: 18.7"))).toEqual({
    major: 18,
    minor: 7,
  });
  expect(
    dumpedFromVersion(
      header(";     Dumped from database version: 18.12 (Debian 18.12-1.pgdg12+1)"),
    ),
  ).toEqual({ major: 18, minor: 12 });
  expect(dumpedFromVersion(header(";"))).toBeNull();
  expect(dumpedFromVersion(header(";     Dumped from database version: 19devel"))).toBeNull();
  expect(dumpedFromVersion("")).toBeNull();
});

test("server versions compare by major, then minor, as numbers", () => {
  expect(versionFromNum(180001)).toEqual({ major: 18, minor: 1 });
  expect(versionFromNum(180012)).toEqual({ major: 18, minor: 12 });
  expect(formatVersion(versionFromNum(180007))).toBe("18.7");
  const v = (major: number, minor: number) => ({ major, minor });
  expect(isOlderVersion(v(18, 1), v(18, 7))).toBe(true);
  expect(isOlderVersion(v(18, 7), v(18, 7))).toBe(false);
  expect(isOlderVersion(v(18, 12), v(18, 7))).toBe(false);
  expect(isOlderVersion(v(18, 9), v(18, 10))).toBe(true);
  expect(isOlderVersion(v(17, 20), v(18, 1))).toBe(true);
  expect(isOlderVersion(v(19, 0), v(18, 7))).toBe(false);
});

// PostgreSQL 18.1: its `pg_dump` writes the `pg_attver` column option of a newer server into the
// dump, and its server rejects that option. Production's `pg_dump` (18.6) does the same.
const OLD_POSTGIS_IMAGE = "imresamu/postgis:18-3.6-bookworm";

describe("a backup of a newer server", () => {
  let source: Container;
  let backupFile: string;

  beforeAll(async () => {
    source = await container();
    // A stale build of the restore image would prove nothing: the bug needs 18.7 or newer.
    const sourceVersion = await serverVersion({ kind: "container", name: source.name });
    expect(isOlderVersion(sourceVersion, { major: 18, minor: 7 })).toBe(false);
    await query(
      source.databaseUrl,
      "create table attver_test (id integer primary key, name text not null)",
    );
    await query(source.databaseUrl, "insert into attver_test values (1, 'Pad')");
    backupFile = join(workDir, "attver.dump");
    const { username, password, pathname } = new URL(source.databaseUrl);
    const child = spawn(
      "docker",
      [
        "run",
        "--rm",
        "-i",
        "--network",
        `container:${source.name}`,
        ...["PGHOST", "PGPORT", "PGUSER", "PGPASSWORD", "PGDATABASE"].flatMap((name) => [
          "-e",
          name,
        ]),
        OLD_POSTGIS_IMAGE,
        "pg_dump",
        ...PG_DUMP_ARGS,
      ],
      {
        env: {
          PATH: process.env.PATH ?? "",
          HOME: process.env.HOME ?? "",
          ...(process.env.DOCKER_HOST ? { DOCKER_HOST: process.env.DOCKER_HOST } : {}),
          PGHOST: "localhost",
          PGPORT: "5432",
          PGUSER: username,
          PGPASSWORD: password,
          PGDATABASE: pathname.slice(1),
        },
        stdio: ["ignore", "pipe", "ignore"],
      },
    );
    const exited = new Promise<number | null>((resolve, reject) => {
      child.on("error", reject);
      child.on("close", resolve);
    });
    await pipeline(child.stdout, createWriteStream(backupFile));
    expect(await exited).toBe(0);

    const { stdout: script } = await promisify(execFile)(
      "docker",
      [
        "run",
        "--rm",
        "-v",
        `${workDir}:/work:ro`,
        POSTGIS_IMAGE,
        "pg_restore",
        "-f",
        "-",
        "/work/attver.dump",
      ],
      { maxBuffer: 16 * 1024 * 1024 },
    );
    expect(script).toMatch(/ALTER COLUMN .* SET \(pg_attver=/);
  }, 180_000);

  test("restores into a container of POSTGIS_IMAGE", async () => {
    const target = await container();

    const report = await restoreBackup(backupFile, { kind: "container", name: target.name });

    expect(report).toEqual({ ok: true, tables: 1, errorLines: 0 });
    expect(await query(target.databaseUrl, "select id, name from attver_test")).toEqual([
      { id: 1, name: "Pad" },
    ]);
  }, 180_000);

  test("is refused by an older server, with both versions", async () => {
    const target = await container(OLD_POSTGIS_IMAGE);
    const targetVersion = await serverVersion({ kind: "container", name: target.name });
    const backupVersion = await serverVersion({ kind: "container", name: source.name });

    const report = await restoreBackup(backupFile, { kind: "container", name: target.name });

    expect(report).toEqual({
      ok: false,
      tables: 0,
      errorLines: 0,
      refused: "server_too_old",
      backupServerVersion: formatVersion(backupVersion),
      targetServerVersion: formatVersion(targetVersion),
    });
    expect(isOlderVersion(targetVersion, backupVersion)).toBe(true);
    expect(await restoredTableCount({ kind: "container", name: target.name })).toBe(0);
  }, 180_000);
});

test("a failed image build gives only a fixed message", async () => {
  const context = join(workDir, "broken-image");
  await mkdir(context);
  await writeFile(join(context, "Dockerfile"), "FROM scratch\nRUN false\n");
  const tag = `padvinder-restore-test-broken:${randomBytes(4).toString("hex")}`;

  await expect(buildImage(tag, context)).rejects.toThrow(
    /^building the restore image failed with exit code \d+$/,
  );
}, 60_000);
