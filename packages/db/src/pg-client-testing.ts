import { spawn } from "node:child_process";
import { platform } from "node:os";

type PgEnv = {
  PGHOST: string;
  PGPORT: string;
  PGUSER: string;
  PGPASSWORD: string;
  PGDATABASE: string;
  PGSSLMODE?: string;
};

// Same shape as `PgClient` in apps/worker/src/backup/run-backup.ts; packages/db must not import from apps.
type PgClient = (
  program: "pg_dump" | "pg_restore" | "psql",
  args: string[],
  pgEnv: PgEnv,
) => { file: string; args: string[]; env: Record<string, string> };

const POSTGIS_IMAGE = "imresamu/postgis:18-3.6-bookworm";

/** Runs a PostgreSQL client program from the PostGIS image, so the version equals the database's. */
export const dockerPgClient: PgClient = (program, args, pgEnv) => {
  const onLinux = platform() === "linux";
  const env: Record<string, string> = {};
  for (const name of ["PATH", "HOME", "LANG", "DOCKER_HOST", "DOCKER_CONFIG"]) {
    const value = process.env[name];
    if (value !== undefined) env[name] = value;
  }
  const host = pgEnv.PGHOST;
  const loopback = host === "localhost" || host === "127.0.0.1";
  Object.assign(env, pgEnv, {
    PGHOST: !onLinux && loopback ? "host.docker.internal" : host,
  });
  const names = Object.keys(pgEnv);
  return {
    file: "docker",
    args: [
      "run",
      "--rm",
      "-i",
      ...(onLinux ? ["--network", "host"] : []),
      ...names.flatMap((name) => ["-e", name]),
      POSTGIS_IMAGE,
      program,
      ...args,
    ],
    env,
  };
};

export async function restoreDumpInto(databaseUrl: string, dump: Uint8Array): Promise<void> {
  const url = new URL(databaseUrl);
  const command = dockerPgClient(
    "pg_restore",
    [
      "--no-owner",
      "--no-privileges",
      "--exit-on-error",
      "-d",
      decodeURIComponent(url.pathname.slice(1)),
    ],
    {
      PGHOST: url.hostname,
      PGPORT: url.port || "5432",
      PGUSER: decodeURIComponent(url.username),
      PGPASSWORD: decodeURIComponent(url.password),
      PGDATABASE: decodeURIComponent(url.pathname.slice(1)),
    },
  );
  const child = spawn(command.file, command.args, {
    env: command.env,
    stdio: ["pipe", "ignore", "pipe"],
  });
  let stderr = "";
  child.stderr.on("data", (chunk: Buffer) => (stderr += chunk.toString()));
  const done = new Promise<void>((resolve, reject) => {
    child.on("error", reject);
    child.on("close", (code) =>
      code === 0 ? resolve() : reject(new Error(`pg_restore exited with ${code}: ${stderr}`)),
    );
  });
  child.stdin.on("error", () => undefined);
  child.stdin.end(dump);
  await done;
}
