# Backups

Read this before you touch the database backup, its settings, `backup.js` or the deploy's backup step.

Design: `docs/superpowers/specs/2026-12-05-export-and-backup-design.md` ("The backup job", "Storage at Backblaze B2", "Encryption and keys", "Settings and secrets"). Operations, rotation and hand checks: `infra/alwaysdata/README.md` ("Operating notes", "Rotating a secret", "Verification").

## What and where

- The worker dumps its database with `pg_dump` (custom format, gzip: the `pg_dump` on Alwaysdata has no zstd), encrypts the output with `age` and uploads it to Backblaze B2 over the S3 API. Only production is backed up, under the prefix `production/` in the bucket; staging's database has no backup (the maintainer's decision, 6 December 2026).
- Object key: `production/<YYYYMMDDTHHMMSSZ>-<reason>.dump.age`, with reason `nightly`, `deploy` or `manual` and the UTC time the run started (`apps/worker/src/backup/object-key.ts`).
- Encryption is X25519 only: `isAgeRecipient` refuses anything but `age1` plus 58 characters, so every backup opens with the `age` program.

## Code

- `apps/worker/src/backup/`: `settings.ts` (`readBackupSettings`), `s3.ts` (signing with `aws4fetch`, streamed `putObject`), `pg-env.ts` (`pgEnvFromUrl`: the password goes in `PGPASSWORD`, never an argument), `run-backup.ts` (`runBackup`, one run), `backup-command.ts`, and `fake-s3.ts` for tests.
- `apps/worker/src/backup.ts` is the entry of `worker/dist/backup.js --reason deploy|manual|nightly`, run from a release directory with `release.env` and the env file. The deploy runs it before a production migration; `pnpm infra:deploy --skip-backup` skips it.
- `apps/worker/src/jobs/database-backup.ts`: queue `database-backup` (`BACKUP_QUEUE`), `registerDatabaseBackupJob`, the Sentry check-ins (`createBackupCheckIns`, production only, and only with `SENTRY_DSN`) and the start-up check (`checkPgDump`: `pg_dump` exists, is not older than the server, and accepts `PG_DUMP_ARGS`; it logs `pg_dump cannot compress the backup` otherwise).

## Settings

Six settings: `BACKUP_S3_ENDPOINT`, `BACKUP_S3_REGION`, `BACKUP_S3_BUCKET`, `BACKUP_S3_ACCESS_KEY_ID`, `BACKUP_S3_SECRET_ACCESS_KEY`, `BACKUP_AGE_RECIPIENT`. Provisioning writes them to production's env file only; staging has no backup settings, so its worker runs without the job, as in development and CI. With some, the worker logs an `error` naming the missing ones and goes on with mails and round closing: a backup setting never stops the worker.

## Tests

- `pg_dump` and `pg_restore` run from the database's own image through `dockerPgClient` (`@padvinder/db/testing`), with `createEmptyPostgisDatabase` and `restoreDumpInto`; no client on the machine. The S3 side is `startFakeS3`, with made-up values (`backup-bucket-test`, `https://s3.example.test`).
- One test runs `age --decrypt`; it skips without `age` on the path, except in CI.

## Sentry monitor

The monitor's maximum run time is 20 minutes (the design value). A first attempt that fails slowly (for example the 5-minute upload timeout) plus the 15-minute retry delay can exceed it, so Sentry may report a timeout even when the retry succeeds.

## Never log

A password, a key or key ID, the bucket name, the endpoint's region, the `age` recipient, `DATABASE_URL`, `pg_dump`'s stderr or any row of data. Allowed: the step that failed, an exit code, an S3 status and B2 error code, the object key's time part, sizes and durations ([monitoring.md](monitoring.md) for the rest).
