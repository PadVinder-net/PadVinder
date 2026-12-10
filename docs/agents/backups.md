# Backups

Read this before you touch the database backup, its settings, `backup.js`, the deploy's backup step, the restore script or the weekly restore test.

Design: `docs/superpowers/specs/2026-12-05-export-and-backup-design.md` ("The backup job", "Storage at Backblaze B2", "Encryption and keys", "The weekly restore test", "Restoring the database", "Settings and secrets"). The procedure itself: [docs/emergency-procedures.md](../emergency-procedures.md) ("Restore the database from a backup"). Operations, rotation and hand checks: `infra/alwaysdata/README.md` ("Operating notes", "Rotating a secret", "Verification").

## What and where

- The worker dumps its database with `pg_dump` (custom format, gzip: the `pg_dump` on Alwaysdata has no zstd), encrypts the output with `age` and uploads it to Backblaze B2 over the S3 API. Only production is backed up, under the prefix `production/` in the bucket; staging's database has no backup (the maintainer's decision, 6 December 2026).
- Object key: `production/<YYYYMMDDTHHMMSSZ>-<reason>.dump.age`, with reason `nightly`, `deploy` or `manual` and the UTC time the run started (`apps/worker/src/backup/object-key.ts`).
- Encryption is X25519 only: `isAgeRecipient` refuses anything but `age1` plus 58 characters, so every backup opens with the `age` program.

## Code

- `apps/worker/src/backup/`: `settings.ts` (`readBackupSettings`), `s3.ts` (signing with `aws4fetch`, streamed `putObject`), `pg-env.ts` (`pgEnvFromUrl`: the password goes in `PGPASSWORD`, never an argument), `run-backup.ts` (`runBackup`, one run), `backup-command.ts`, and `fake-s3.ts` for tests.
- `apps/worker/src/backup.ts` is the entry of `worker/dist/backup.js --reason deploy|manual|nightly`, run from a release directory with `release.env` and the env file. The deploy runs it before a production migration; `pnpm infra:deploy --skip-backup` skips it.
- `apps/worker/src/jobs/database-backup.ts`: logs a failure inside the job's Sentry span, so the error event carries the job's breadcrumbs. Queue `database-backup` (`BACKUP_QUEUE`), `registerDatabaseBackupJob`, the Sentry check-ins (`createBackupCheckIns`, production only, and only with `SENTRY_DSN`) and the start-up check (`checkPgDump`: `pg_dump` exists, is not older than the server, and accepts `PG_DUMP_ARGS`; it logs `pg_dump cannot compress the backup` otherwise).

## Settings

Six settings: `BACKUP_S3_ENDPOINT`, `BACKUP_S3_REGION`, `BACKUP_S3_BUCKET`, `BACKUP_S3_ACCESS_KEY_ID`, `BACKUP_S3_SECRET_ACCESS_KEY`, `BACKUP_AGE_RECIPIENT`. Provisioning writes them to production's env file only; staging has no backup settings, so its worker runs without the job, as in development and CI. With some, the worker logs an `error` naming the missing ones and goes on with mails and round closing: a backup setting never stops the worker.

## Tests

- `pg_dump` and `pg_restore` run from the database's own image through `dockerPgClient` (`@padvinder/db/testing`), with `createEmptyPostgisDatabase` and `restoreDumpInto`; no client on the machine. The S3 side is `startFakeS3`, with made-up values (`backup-bucket-test`, `https://s3.example.test`).
- One test runs `age --decrypt`; it skips without `age` on the path, except in CI.

## Restore

- `scripts/lib/pg-restore.ts` is the one restore library: `pg_restore` 18 runs in the restore image (`POSTGIS_IMAGE`) through Docker, as a user without superuser rights, in one transaction, with the extension entries marked out of the list (`filterRestoreList`). `restoreBackup` refuses a database that is not empty (`relationsOutsideExtensions`): `--clean` would leave a table that a newer migration added. `pnpm restore:backup --file <dump> (--container <name> | --database-url-env <NAME>)` is the runbook's command; the password is read from the named environment variable and never goes in an argument.
- **The restore server runs at least production's PostgreSQL minor version.** A newer server can dump what an older one rejects: since 18.7 every column has the option `pg_attver`, and production's older `pg_dump` (18.6) writes it into the backup, which 18.1 refuses. `restoreBackup` therefore refuses a server older than the backup's `Dumped from database version` (`refused: "server_too_old"`, with both versions).
- **The restore image is our own,** `padvinder-restore-postgis:18` from `infra/postgis/Dockerfile`: the official `postgres:18-bookworm` (multi-arch, follows the minor releases, Debian 12) with PostGIS 3.6 from PGDG's archive (PGDG's main repository holds only the newest PostGIS). No public PostGIS image had 18.7 on 9 December 2026 (the maintainer's decision that day): `imresamu/postgis` was 18.1 on amd64, and `postgis/postgis` is amd64 only and was last pushed in October 2026. `ensureRestoreImage` builds it with `--pull` before the first use in a process, so it needs Docker with internet access; Docker's cache makes a repeat build fast. A failed build is the fixed message "building the restore image failed". The development and CI database still use `imresamu/postgis:18-3.6-bookworm`.
- `scripts/backup-restore-test.ts` is the weekly test: it takes the newest `-nightly` object of `production/` (`newestNightly`, in `scripts/lib/backup-restore-check.ts`), decrypts it with the `age` program, restores it with the same library into a fresh container and checks it (`evaluateRestore`). The workflow `backup-restore-test.yml` runs it on Mondays and by hand in the environment `backup-test`. A scheduled workflow is switched off after 60 days without activity in the repository: the yearly drill checks that it is still enabled.
- **The log is public.** Both print counts, times and a fixed failure text only (an S3 failure adds its HTTP status and S3 error code, such as `S3 status 403, AccessDenied`; a server too old adds both PostgreSQL versions), never `pg_restore`'s stderr (it can hold a row of data), a name, the bucket or a setting. Nothing of the restored database leaves the runner. The private key is written to a file of mode 600 and removed in a `finally`.
- After a restore, `pnpm admin mark-restored --backup-taken-at <time>` adds a row to `data_restores` (a server-made ID, audit entry `data.restored`); `GET /api/me` reports the newest as `dataRestore`, so phones send their recent checks again ([drain-checks.md](drain-checks.md), "Replay after a restore"). `deleted-accounts-since` and `delete-account` redo account deletions ([administration.md](administration.md)).

## Sentry monitor

The monitor's maximum run time is 20 minutes (the design value). A first attempt that fails slowly (for example the 5-minute upload timeout) plus the 15-minute retry delay can exceed it, so Sentry may report a timeout even when the retry succeeds.

## Never log

A password, a key or key ID, the bucket name, the endpoint's region, the `age` recipient, `DATABASE_URL`, `pg_dump`'s stderr or any row of data. Allowed: the step that failed, an exit code, an S3 status and B2 error code, the object key's time part, sizes and durations. For an error that is not a `BackupError` (step `unknown`): its name, Node's error code and system call, and its top stack frames without directories (`unexpectedErrorKind` in `apps/worker/src/backup/unexpected-error.ts`), never its message ([monitoring.md](monitoring.md) for the rest).
