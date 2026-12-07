import { createHash } from "node:crypto";
import { spawn } from "node:child_process";
import { createWriteStream } from "node:fs";
import { mkdtemp, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { withoutTracing } from "@padvinder/monitoring";
import { Encrypter } from "age-encryption";
import { backupKeyTime, backupObjectKey, type BackupReason } from "./object-key";
import { pgEnvFromUrl, type PgEnv } from "./pg-env";
import { putObject, S3Error } from "./s3";
import type { BackupSettings } from "./settings";

export type { PgEnv };

export type PgClient = (
  program: "pg_dump" | "pg_restore" | "psql",
  args: string[],
  pgEnv: PgEnv,
) => { file: string; args: string[]; env: Record<string, string> };

export const localPgClient: PgClient = (program, args, pgEnv) => {
  const env: Record<string, string> = {};
  for (const name of ["PATH", "HOME", "LANG"]) {
    const value = process.env[name];
    if (value !== undefined) env[name] = value;
  }
  return { file: program, args, env: { ...env, ...pgEnv } };
};

// gzip, not zstd: the pg_dump on Alwaysdata is built without zstd (found by the maintainer,
// 7 December 2026), and gzip (zlib) is in every build.
export const PG_DUMP_ARGS = ["--format=custom", "--compress=gzip", "--lock-wait-timeout=60000"];

export type BackupResult = {
  key: string;
  keyTime: string;
  sizeBytes: number;
  durationMs: number;
};

export class BackupError extends Error {
  constructor(
    readonly step: "dump" | "encrypt" | "upload",
    readonly details: {
      exitCode?: number | null;
      s3Status?: number | null;
      s3Code?: string | null;
      stderrLength?: number | null;
    } = {},
  ) {
    super(`Backup failed at step ${step}`);
    this.name = "BackupError";
  }

  get exitCode(): number | null {
    return this.details.exitCode ?? null;
  }
  get s3Status(): number | null {
    return this.details.s3Status ?? null;
  }
  get s3Code(): string | null {
    return this.details.s3Code ?? null;
  }
  get stderrLength(): number | null {
    return this.details.stderrLength ?? null;
  }
}

export async function runBackup(input: {
  databaseUrl: string;
  environment: string;
  reason: BackupReason;
  settings: BackupSettings;
  pgClient?: PgClient;
  now?: () => Date;
  fetch?: typeof fetch;
  /** Aborted by the job's expiry: ends `pg_dump` and the upload, and the run throws. */
  signal?: AbortSignal;
}): Promise<BackupResult> {
  const started = Date.now();
  const takenAt = (input.now ?? (() => new Date()))();
  const key = backupObjectKey(input.environment, takenAt, input.reason);
  const dir = await mkdtemp(join(tmpdir(), "padvinder-backup-"));
  try {
    if (input.signal?.aborted) throw new BackupError("dump");
    const file = join(dir, "backup.dump.age");
    const { sha256Hex, md5Base64, size, stderrLength } = await dumpAndEncrypt(input, file);
    try {
      // The B2 URL must not reach a Sentry span, breadcrumb or header.
      await withoutTracing(() =>
        putObject(
          {
            endpoint: input.settings.endpoint,
            region: input.settings.region,
            bucket: input.settings.bucket,
            accessKeyId: input.settings.accessKeyId,
            secretAccessKey: input.settings.secretAccessKey,
          },
          key,
          { path: file, size, sha256Hex, md5Base64 },
          { fetch: input.fetch, signal: input.signal },
        ),
      );
    } catch (error) {
      if (error instanceof S3Error) {
        throw new BackupError("upload", {
          s3Status: error.status,
          s3Code: error.code,
          stderrLength,
        });
      }
      throw new BackupError("upload");
    }
    return {
      key,
      keyTime: backupKeyTime(takenAt),
      sizeBytes: size,
      durationMs: Date.now() - started,
    };
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

async function dumpAndEncrypt(
  input: Parameters<typeof runBackup>[0],
  file: string,
): Promise<{ sha256Hex: string; md5Base64: string; size: number; stderrLength: number }> {
  const command = (input.pgClient ?? localPgClient)(
    "pg_dump",
    PG_DUMP_ARGS,
    pgEnvFromUrl(input.databaseUrl),
  );
  const child = spawn(command.file, command.args, {
    env: command.env,
    stdio: ["ignore", "pipe", "pipe"],
  });
  let aborted = false;
  const abort = () => {
    aborted = true;
    child.kill("SIGTERM");
  };
  if (input.signal?.aborted) abort();
  else input.signal?.addEventListener("abort", abort, { once: true });
  let stderrLength = 0;
  child.stderr.on("data", (chunk: Buffer) => {
    stderrLength += chunk.length;
  });
  const exit = new Promise<number | null>((resolve) => {
    child.on("error", () => resolve(null));
    child.on("close", (code) => resolve(code));
  });

  const sha256 = createHash("sha256");
  const md5 = createHash("md5");
  let size = 0;
  const encryptStep = (async () => {
    const encrypter = new Encrypter();
    encrypter.addRecipient(input.settings.ageRecipient);
    const encrypted = await encrypter.encrypt(
      Readable.toWeb(child.stdout) as ReadableStream<Uint8Array>,
    );
    const counted = encrypted.pipeThrough(
      new TransformStream<Uint8Array, Uint8Array>({
        transform(chunk, controller) {
          sha256.update(chunk);
          md5.update(chunk);
          size += chunk.length;
          controller.enqueue(chunk);
        },
      }),
    );
    await pipeline(
      Readable.fromWeb(counted as import("node:stream/web").ReadableStream<Uint8Array>),
      createWriteStream(file, { mode: 0o600 }),
    );
  })();
  let encryptFailed = false;
  const encryptOutcome = encryptStep.then(
    () => null,
    (error: unknown) => {
      // pg_dump blocks on a full pipe when nobody reads its output.
      encryptFailed = true;
      child.kill("SIGTERM");
      return error ?? new Error("encrypt failed");
    },
  );
  const [exitCode, encrypted] = await Promise.all([exit, encryptOutcome]);
  input.signal?.removeEventListener("abort", abort);
  if (aborted)
    throw new BackupError(encryptFailed ? "encrypt" : "dump", { exitCode, stderrLength });
  if (encryptFailed) throw new BackupError("encrypt", { exitCode, stderrLength });
  if (exitCode !== 0) throw new BackupError("dump", { exitCode, stderrLength });
  if (encrypted !== null) throw new BackupError("encrypt", { exitCode, stderrLength });
  const written = (await stat(file)).size;
  if (written !== size) throw new BackupError("encrypt", { exitCode, stderrLength });
  return { sha256Hex: sha256.digest("hex"), md5Base64: md5.digest("base64"), size, stderrLength };
}
