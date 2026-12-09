// Restores a `pg_dump` backup (custom format) into an empty database with PostGIS, as a user
// without superuser rights. `pg_restore` and `psql` run from the PostGIS image through Docker, so
// their version equals the database's and nothing is installed on the machine. Used by
// `scripts/restore-backup.ts` and the weekly restore test. Plain Node.js: the only import is a
// leaf module.
//
// Never print `pg_restore`'s stderr: it can hold SQL and row text. Only its lines are counted.
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { platform, tmpdir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { pgEnvFromUrl, type PgEnv } from "../../apps/worker/src/backup/pg-env.ts";

// The restore server must run at least production's minor version. Since 18.7 a server keeps
// `pg_attver` in each column's options; a `pg_dump` older than 18.7, such as Alwaysdata's 18.6,
// dumps it as `ALTER COLUMN … SET (pg_attver=…)`, which a server older than 18.7 rejects (the
// weekly restore test failed on this on 9 December 2026). No public PostGIS image had 18.7 then:
// imresamu/postgis's 18-3.6 tags were 18.1 on amd64 (last pushed 9 February 2026; only its arm64
// alpine tag had 18.7), and postgis/postgis is amd64 only and was last pushed 26 October 2026. So
// the restore runs in our own image (`infra/postgis/Dockerfile`, the maintainer's decision, 9
// December 2026), built here on first use.
export const POSTGIS_IMAGE = "padvinder-restore-postgis:18";
const POSTGIS_IMAGE_CONTEXT = join(import.meta.dirname, "../../infra/postgis");

// One transaction: the restore lands completely or not at all.
export const PG_RESTORE_ARGS = [
  "--no-owner",
  "--no-privileges",
  "--single-transaction",
  "--exit-on-error",
];

export type RestoreTarget =
  | { kind: "url"; databaseUrl: string }
  | { kind: "container"; name: string };

export type RestoreReport = {
  ok: boolean;
  tables: number;
  errorLines: number;
  refused?: "not_empty" | "server_too_old";
  /** With `not_empty`: the relations already in the database. */
  relations?: number;
  /** With `server_too_old`: `major.minor` of the server the backup was dumped from. */
  backupServerVersion?: string;
  /** With `server_too_old`: `major.minor` of the target's server. */
  targetServerVersion?: string;
};

export type ServerVersion = { major: number; minor: number };

// The made-up credentials of a local restore container; it listens on 127.0.0.1 only.
const CONTAINER_USER = "restorer";
const CONTAINER_PASSWORD = "restorer";
const CONTAINER_DATABASE = "padvinder";
const CONTAINER_SUPERUSER_PASSWORD = "postgres";
// The locale of the development databases.
const INITDB_ARGS = "--encoding=UTF8 --locale-provider=builtin --locale=C.UTF-8";

// Only the extension's owner may run these entries; the target has PostGIS already. The rows of
// `spatial_ref_sys` that `pg_dump` keeps are those a user added, and PadVinder adds none.
const EXTENSION_ENTRY =
  /^\d+; \d+ \d+ (EXTENSION - postgis|COMMENT - EXTENSION postgis|TABLE DATA public spatial_ref_sys)(\s|$)/;

// Indexes and composite types are left out: those of an extension are not its members in
// `pg_depend` (their table or type is), and they come with a table or type anyway.
const RELATIONS_OUTSIDE_EXTENSIONS =
  "select count(*) from pg_class c join pg_namespace n on n.oid = c.relnamespace " +
  "where n.nspname not in ('pg_catalog', 'information_schema', 'pg_toast') " +
  "and c.relkind in ('r', 'p', 'v', 'm', 'S', 'f') " +
  "and not exists (select 1 from pg_depend d where d.objid = c.oid and d.deptype = 'e')";

const TABLES_OUTSIDE_EXTENSIONS = `${RELATIONS_OUTSIDE_EXTENSIONS} and c.relkind in ('r', 'p')`;

/** Marks out with `;` the entries of a `pg_restore --list` text that belong to PostGIS. */
export function filterRestoreList(list: string): string {
  return list
    .split("\n")
    .map((line) => (EXTENSION_ENTRY.test(line) ? `;${line}` : line))
    .join("\n");
}

/**
 * The server version in the header of a `pg_restore --list` text (`Dumped from database version`),
 * or null without that line.
 */
export function dumpedFromVersion(list: string): ServerVersion | null {
  const match = /^;\s*Dumped from database version: (\d+)\.(\d+)/m.exec(list);
  return match ? { major: Number(match[1]), minor: Number(match[2]) } : null;
}

/** The version in PostgreSQL's `server_version_num`, such as 180007 for 18.7. */
export function versionFromNum(num: number): ServerVersion {
  return { major: Math.floor(num / 10_000), minor: num % 10_000 };
}

export function isOlderVersion(version: ServerVersion, than: ServerVersion): boolean {
  return version.major !== than.major ? version.major < than.major : version.minor < than.minor;
}

export function formatVersion(version: ServerVersion): string {
  return `${version.major}.${version.minor}`;
}

type RunResult = { code: number | null; stdout: string; stderrLines: number };

function dockerEnv(extra: Record<string, string> = {}): Record<string, string> {
  const env: Record<string, string> = {};
  for (const name of ["PATH", "HOME", "LANG", "DOCKER_HOST", "DOCKER_CONFIG", "DOCKER_CONTEXT"]) {
    const value = process.env[name];
    if (value !== undefined) env[name] = value;
  }
  return { ...env, ...extra };
}

/** Runs `docker` with `args`. Stderr is only counted, in lines; it is never kept. */
function docker(
  args: string[],
  options: { env?: Record<string, string>; stdin?: string } = {},
): Promise<RunResult> {
  return new Promise((resolvePromise, reject) => {
    const child = spawn("docker", args, {
      env: dockerEnv(options.env),
      stdio: ["pipe", "pipe", "pipe"],
    });
    let stdout = "";
    let stderrLines = 0;
    let partial = false;
    child.stdout.on("data", (chunk: Buffer) => (stdout += chunk.toString()));
    child.stderr.on("data", (chunk: Buffer) => {
      for (const char of chunk.toString()) {
        if (char === "\n") {
          stderrLines++;
          partial = false;
        } else {
          partial = true;
        }
      }
    });
    child.on("error", reject);
    child.on("close", (code) =>
      resolvePromise({ code, stdout, stderrLines: stderrLines + (partial ? 1 : 0) }),
    );
    child.stdin.on("error", () => undefined);
    child.stdin.end(options.stdin ?? "");
  });
}

async function dockerOrThrow(
  step: string,
  args: string[],
  options?: { env?: Record<string, string>; stdin?: string },
): Promise<string> {
  const result = await docker(args, options);
  if (result.code !== 0) throw new Error(`${step} failed with exit code ${result.code}`);
  return result.stdout;
}

/**
 * Builds the image `tag` from the Dockerfile in `context`. The build's output is never kept: a
 * failure is a fixed message.
 */
export async function buildImage(tag: string, context: string): Promise<void> {
  await dockerOrThrow("building the restore image", [
    "build",
    "--pull",
    "--quiet",
    "--tag",
    tag,
    context,
  ]);
}

let imageBuild: Promise<void> | undefined;

/**
 * Builds `POSTGIS_IMAGE`, once per process. `--pull` takes the newest minor release of the base
 * image; with an unchanged base, Docker's cache makes the build take seconds.
 */
export function ensureRestoreImage(): Promise<void> {
  imageBuild ??= buildImage(POSTGIS_IMAGE, POSTGIS_IMAGE_CONTEXT).catch((error: unknown) => {
    imageBuild = undefined;
    throw error;
  });
  return imageBuild;
}

/** Docker arguments and environment that reach the target's database as the restoring user. */
function connection(target: RestoreTarget): {
  prefix: string[];
  connect: string[];
  env: Record<string, string>;
} {
  if (target.kind === "container") {
    return {
      prefix: ["exec", "-i", "-e", "PGPASSWORD", target.name],
      connect: ["-h", "localhost", "-U", CONTAINER_USER, "-d", CONTAINER_DATABASE],
      env: { PGPASSWORD: CONTAINER_PASSWORD },
    };
  }
  const pgEnv: PgEnv = pgEnvFromUrl(target.databaseUrl);
  const loopback = ["localhost", "127.0.0.1", "::1"].includes(pgEnv.PGHOST);
  const onLinux = platform() === "linux";
  const env: Record<string, string> = { ...pgEnv };
  if (loopback && !onLinux) env.PGHOST = "host.docker.internal";
  if (!loopback && env.PGSSLMODE === undefined) env.PGSSLMODE = "require";
  return {
    prefix: [
      "run",
      "--rm",
      "-i",
      ...(loopback && onLinux ? ["--network", "host"] : []),
      ...Object.keys(env).flatMap((name) => ["-e", name]),
    ],
    connect: ["-d", pgEnv.PGDATABASE],
    env,
  };
}

/** The rows of `query` as `psql -tA` prints them, one string per row. Stderr is never kept. */
export async function queryRows(target: RestoreTarget, query: string): Promise<string[]> {
  const { prefix, connect, env } = connection(target);
  if (target.kind === "url") await ensureRestoreImage();
  const image = target.kind === "url" ? [POSTGIS_IMAGE] : [];
  const stdout = await dockerOrThrow(
    "psql",
    [...prefix, ...image, "psql", ...connect, "-X", "-tA", "-v", "ON_ERROR_STOP=1", "-c", query],
    { env },
  );
  return stdout.split("\n").filter((line) => line !== "");
}

/** The single integer `query` answers. */
export async function queryCount(target: RestoreTarget, query: string): Promise<number> {
  const rows = await queryRows(target, query);
  const value = Number(rows[0]);
  if (rows.length !== 1 || !Number.isInteger(value)) throw new Error("psql gave no count");
  return value;
}

export async function serverVersion(target: RestoreTarget): Promise<ServerVersion> {
  return versionFromNum(await queryCount(target, "show server_version_num"));
}

/** Relations outside the system schemas that are not part of an extension. */
export function relationsOutsideExtensions(target: RestoreTarget): Promise<number> {
  return queryCount(target, RELATIONS_OUTSIDE_EXTENSIONS);
}

/** Tables outside the system schemas that are not part of an extension. */
export function restoredTableCount(target: RestoreTarget): Promise<number> {
  return queryCount(target, TABLES_OUTSIDE_EXTENSIONS);
}

/**
 * Starts a PostGIS container for a restore: database `padvinder`, owned by the role `restorer`
 * without superuser rights, with PostGIS created by the superuser. Published on a free port of
 * 127.0.0.1. The password is made up: the container is local and disposable. Tests pass another
 * `image` for an older server.
 */
export async function startRestoreContainer(
  name: string,
  image: string = POSTGIS_IMAGE,
): Promise<{ name: string; databaseUrl: string; stop(): Promise<void> }> {
  if (image === POSTGIS_IMAGE) await ensureRestoreImage();
  const stop = async () => {
    await docker(["rm", "-f", "-v", name]);
  };
  await dockerOrThrow(
    "docker run",
    [
      "run",
      "-d",
      "--name",
      name,
      "-p",
      "127.0.0.1::5432",
      "-e",
      "POSTGRES_PASSWORD",
      "-e",
      "POSTGRES_INITDB_ARGS",
      image,
    ],
    {
      env: { POSTGRES_PASSWORD: CONTAINER_SUPERUSER_PASSWORD, POSTGRES_INITDB_ARGS: INITDB_ARGS },
    },
  );
  try {
    await waitUntilReady(name);
    // Through stdin, so the password is not in an argument.
    await dockerOrThrow(
      "creating the restore role",
      [
        "exec",
        "-i",
        name,
        "psql",
        "-U",
        "postgres",
        "-d",
        "postgres",
        "-X",
        "-q",
        "-v",
        "ON_ERROR_STOP=1",
      ],
      {
        stdin:
          `create role ${CONTAINER_USER} login password '${CONTAINER_PASSWORD}';\n` +
          `create database ${CONTAINER_DATABASE} owner ${CONTAINER_USER};\n`,
      },
    );
    await dockerOrThrow("creating PostGIS", [
      "exec",
      name,
      "psql",
      "-U",
      "postgres",
      "-d",
      CONTAINER_DATABASE,
      "-X",
      "-q",
      "-v",
      "ON_ERROR_STOP=1",
      "-c",
      "create extension postgis",
    ]);
    const port = (await dockerOrThrow("docker port", ["port", name, "5432/tcp"]))
      .split("\n")
      .map((line) => /^127\.0\.0\.1:(\d+)$/.exec(line.trim())?.[1])
      .find((found) => found !== undefined);
    if (!port) throw new Error("The restore container has no published port");
    return {
      name,
      databaseUrl: `postgres://${CONTAINER_USER}:${CONTAINER_PASSWORD}@127.0.0.1:${port}/${CONTAINER_DATABASE}`,
      stop,
    };
  } catch (error) {
    await stop();
    throw error;
  }
}

// The image's entrypoint first runs a server on its socket only, for the init scripts, and then
// the real one; only the real one listens on TCP.
async function waitUntilReady(name: string): Promise<void> {
  const deadline = Date.now() + 120_000;
  for (;;) {
    const result = await docker([
      "exec",
      name,
      "pg_isready",
      "-h",
      "localhost",
      "-U",
      "postgres",
      "-q",
    ]);
    if (result.code === 0) return;
    if (Date.now() > deadline) throw new Error("The restore container did not start in 2 minutes");
    await new Promise((resolveTimer) => setTimeout(resolveTimer, 500));
  }
}

/**
 * Restores `dumpFile` into `target` with `PG_RESTORE_ARGS`, without the PostGIS entries. Refuses a
 * database that holds any relation outside the system schemas and extensions (the maintainer's
 * decision, 6 December 2026: a restore goes only into an empty database), and a server older than
 * the backup's, which can reject what a newer server dumps (see `POSTGIS_IMAGE`).
 */
export async function restoreBackup(
  dumpFile: string,
  target: RestoreTarget,
): Promise<RestoreReport> {
  await ensureRestoreImage();
  const relations = await relationsOutsideExtensions(target);
  if (relations > 0)
    return { ok: false, tables: 0, errorLines: 0, refused: "not_empty", relations };

  const dumpPath = resolve(dumpFile);
  const listDir = await mkdtemp(join(tmpdir(), "padvinder-restore-"));
  try {
    const list = await dockerOrThrow("pg_restore --list", [
      "run",
      "--rm",
      "-v",
      `${dirname(dumpPath)}:/work:ro`,
      POSTGIS_IMAGE,
      "pg_restore",
      "--list",
      `/work/${basename(dumpPath)}`,
    ]);
    const backupVersion = dumpedFromVersion(list);
    if (backupVersion !== null) {
      const targetVersion = await serverVersion(target);
      if (isOlderVersion(targetVersion, backupVersion)) {
        return {
          ok: false,
          tables: 0,
          errorLines: 0,
          refused: "server_too_old",
          backupServerVersion: formatVersion(backupVersion),
          targetServerVersion: formatVersion(targetVersion),
        };
      }
    }
    await writeFile(join(listDir, "restore.list"), filterRestoreList(list));

    const restored =
      target.kind === "container"
        ? await restoreInContainer(target, dumpPath, join(listDir, "restore.list"))
        : await restoreFromImage(target, dumpPath, listDir);
    return {
      ok: restored.code === 0,
      tables: await restoredTableCount(target),
      errorLines: restored.stderrLines,
    };
  } finally {
    await rm(listDir, { recursive: true, force: true });
  }
}

async function restoreInContainer(
  target: Extract<RestoreTarget, { kind: "container" }>,
  dumpPath: string,
  listPath: string,
): Promise<RunResult> {
  const dir = `/tmp/padvinder-restore-${randomBytes(6).toString("hex")}`;
  await dockerOrThrow("preparing the container", ["exec", target.name, "mkdir", "-p", dir]);
  try {
    await dockerOrThrow("copying the backup", [
      "cp",
      dumpPath,
      `${target.name}:${dir}/backup.dump`,
    ]);
    await dockerOrThrow("copying the list", ["cp", listPath, `${target.name}:${dir}/restore.list`]);
    const { prefix, connect, env } = connection(target);
    return await docker(
      [
        ...prefix,
        "pg_restore",
        ...connect,
        ...PG_RESTORE_ARGS,
        `--use-list=${dir}/restore.list`,
        `${dir}/backup.dump`,
      ],
      { env },
    );
  } finally {
    await docker(["exec", target.name, "rm", "-rf", dir]);
  }
}

async function restoreFromImage(
  target: Extract<RestoreTarget, { kind: "url" }>,
  dumpPath: string,
  listDir: string,
): Promise<RunResult> {
  const { prefix, connect, env } = connection(target);
  return docker(
    [
      ...prefix,
      "-v",
      `${dirname(dumpPath)}:/work:ro`,
      "-v",
      `${listDir}:/list:ro`,
      POSTGIS_IMAGE,
      "pg_restore",
      ...connect,
      ...PG_RESTORE_ARGS,
      "--use-list=/list/restore.list",
      `/work/${basename(dumpPath)}`,
    ],
    { env },
  );
}
