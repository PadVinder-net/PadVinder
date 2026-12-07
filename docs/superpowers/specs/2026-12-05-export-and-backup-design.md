# Export and backup (slice 1, part 4)

Date: 5 December 2026. Status: approved by the maintainer on 6 December 2026.

## Intent

Slice 1 of the plan includes "gegevensopslag, back-up en export", and v1 has the acceptance criterion "Gegevens zijn veilig opgeslagen, afgeschermd en herstelbaar vanuit een back-up". The 2027 season is the baseline measurement of "Pad uit de put" and cannot be redone, so data safety comes before features.

Today Alwaysdata makes one dump a day of each database, kept 7 days, in another data center, with no recovery to an earlier moment. One bad night (a broken migration, data removed by mistake, a lost account) can cost up to a day of drain checks, and nobody has ever tried a restore. This design adds:

- **A nightly, encrypted backup** of the production database (03:00), plus one before every production deploy, to a second location outside Alwaysdata (Backblaze B2, Amsterdam), which cannot be deleted before its time, not even with a leaked key.
- **Phones that resend after a restore.** The app keeps every field write it sent for 14 days and sends them again when the server says it was restored. Field writes are idempotent by their client-made ID, so this fills the gap since the backup without doubles.
- **Proof that it works:** a weekly automatic restore test, a yearly restore drill by the maintainer, and an alert when backups stop.
- **A runbook** for an outage on a migration night and for a restore.
- **What export means in v1:** nothing new (see "Export in v1").

## Goals

- Drain checks, rounds and safety clearances from phones are not lost, as long as the phone is opened again within 14 days. What only the server knows (accounts, memberships, administration) is lost for at most the day since the last backup.
- A backup exists outside Alwaysdata, in the EU, readable only with a key that the server does not hold, and protected against deletion for its whole retention.
- A restore is tried automatically every week, and by hand once a year before the season.
- The maintainer learns the same morning when a nightly backup did not run.
- A second person holds the keys, so the data survives if the maintainer drops out.
- The backup is also the exit copy: a standard `pg_dump` that loads into any PostgreSQL 18 with PostGIS 3.6.

## Non-goals

- A new export screen. Organization admins have "Download putten"; "Download controles" and the research export are later (decided on 3 December 2026; slice 17). See "Export in v1".
- Backing up staging _(the maintainer, 6 December 2026: no backup of staging)_. Only production's database is backed up; staging has no backup settings, no backup job and no backup before deploys.
- Backing up files. There are none yet besides the env file and the releases; photos get their own backup when the storage interface gets them.
- Continuous copying of the database (WAL archiving, a replica). Alwaysdata's managed PostgreSQL gives no replication rights.
- A "late check": entering a check afterwards with a time in the past (the maintainer, 5 December 2026: maybe later).
- Monthly or yearly copies (the maintainer, 5 December 2026).
- Removing one person's data from backups on request (see "Privacy").

## Anti-goals

- A backup that the server, or someone with the server's keys, can read or delete.
- A backup that nobody has ever restored.
- Backups that stop without anyone noticing.
- Personal data in a public place: no backup content, row, name or address in a GitHub Actions log (the repository is public), a Sentry event or a log line.
- A restore that doubles a check, or brings back an account its owner deleted.
- Lock-in: the backup format, the storage protocol and the encryption are all standard and work with another host or another storage service.

## Constraints

- Running costs stay very low (AGENTS.md, "Constraints behind these choices"). B2 is free up to 10 GB; this design stays within that or costs cents.
- Data stays in the EU: the bucket is in B2's EU region (Amsterdam). Backblaze is a US company with an EEA data processing agreement; the backups are encrypted with a key Backblaze never sees.
- Scheduling lives in pg-boss, not the host's cron (AGENTS.md, "Backend").
- The repository is public: no account name, bucket name, key or host name that is not already in it.
- PostgreSQL 18.7 and PostGIS 3.6.2 on Alwaysdata; `pg_dump` 18.4 on the SSH host (the maintainer, 5 December 2026). `pg_dump` refuses a server of a newer major version than its own, so the client must be 18 or newer.
- The worker shares 1 GB of RAM with the API and with staging.
- v1 ships in January 2027; feature freeze around 1 February.

## Approaches

**How much may be lost** (5 and 6 December 2026). Considered: (A) an hourly dump only, losing up to an hour of checks on a migration night; (B) an hourly dump, and phones that keep what they sent and resend it after a restore; (C) continuous copying of the database. C needs replication rights a managed database does not give. Chosen on 5 December: B ("cheap insurance"), because the client-made IDs already make every field write safe to resend. On 6 December the maintainer changed the hourly dump to a daily one: with the phones resending, hourly is overkill. It runs at 03:00, when the evening's checks are in. Not 02:00: on the last Sunday of March, in the middle of the migration, the clock jumps from 02:00 to 03:00 and a 02:00 run may be skipped.

**The second location** (5 December 2026). Considered: Backblaze B2 (Amsterdam; S3 API; Object Lock; keys without delete rights; free up to 10 GB, then $6.95 per TB a month), Hetzner Storage Box (Germany or Finland; SFTP and rsync; read-only snapshots; € 3.20 a month), and Scaleway, OVHcloud and Cloudflare R2 (S3; similar or vaguer on locks and prices). Chosen: B2, because Object Lock makes deletion impossible even for a leaked key, the S3 API is the most portable protocol, and it costs nothing at this size. Sources: Backblaze's pricing, Object Lock, application key and EU region pages; Hetzner's Storage Box pages.

**Where the dump runs** _(author's call)_. Considered: (1) a pg-boss job in the worker; (2) a scheduled task of Alwaysdata on the SSH host; (3) a scheduled GitHub Actions workflow that dumps over the internet. Chosen: 1, because scheduling lives in pg-boss, the worker already runs and reports to Sentry, and the job is TypeScript with tests. 2 is plan B if `pg_dump` turns out to be missing on the service machines (see "Verification"). 3 is rejected: scheduled workflows start late or are skipped under load, their logs are public, and GitHub disables them after 60 days without activity in the repository.

**How long backups are kept** (5 December 2026). Considered: hourly for 48 hours and daily for 35 days, with or without monthly copies for 12 months or longer. The maintainer chose no monthly copies: damage found months later is very unlikely. With daily backups only (6 December), every copy is kept 35 days: one bucket, one rule.

## Design

### What is backed up

The production database, all of it: every schema (the application's tables, Drizzle's migrations table, pg-boss's queue), in `pg_dump`'s custom format. Nothing else (see "Non-goals"). Alwaysdata's own daily dumps stay as a second layer: 7 days, same provider, restorable in its panel.

### The backup job

A pg-boss job in the worker, queue `database-backup`, every night at 03:00 Europe/Amsterdam, with the patterns of the other jobs (`apps/worker/src/jobs/round-closing.ts`: upserted queue and schedule, `runJobInSpan`, one logger per job).

- **On only when configured.** The job is registered only when all backup settings are present (see "Settings and secrets"); with none, it is off (development, CI). Provisioning writes them for production only. With some but not all, the worker logs an `error` naming the missing ones (never values) and runs without the job _(author's call: the worker also sends mails and closes rounds, so a backup setting must not stop it)_.
- **One run:** `pg_dump --format=custom --compress=gzip` (zstd until 7 December 2026: the `pg_dump` on Alwaysdata is built without it, found by the maintainer) of the database in `DATABASE_URL`, its output encrypted with `age` to `BACKUP_AGE_RECIPIENT`, uploaded with the S3 API to `<environment>/<UTC time>-nightly.dump.age` (for example `production/20270312T020000Z-nightly.dump.age`), the environment from `PADVINDER_ENVIRONMENT`. Compression happens in `pg_dump`, before encryption, because encrypted data does not compress.
- **The password never in an argument.** `pg_dump` gets the connection through `PGHOST`, `PGPORT`, `PGUSER`, `PGPASSWORD` and `PGDATABASE` in its own environment, read from `DATABASE_URL`, as the database session in "Operating notes" of `infra/alwaysdata/README.md` does: other users of a shared host can read arguments.
- **Bounded memory.** The run streams from `pg_dump` through the encryption to the upload, or through a temporary file in the worker's own directory, removed afterwards; it never holds the whole dump in memory. Its peak is measured on a production run (see "Verification").
- **Never two at once.** A run that is still going when the next is due makes the next one skip (pg-boss singleton or a policy on the queue).
- **Failures.** A failed run (`pg_dump` exit code, encryption, upload) logs at `error`, which becomes a Sentry issue, and is retried once after 15 minutes, then waits for the next night _(author's call)_; the maintainer can run a backup on demand. The log line holds the step that failed, the exit code and the S3 status, never `pg_dump`'s stderr (it can quote a value) or a bucket name. A successful run logs at `info` with the object key's time part, the size in bytes and the duration.
- **Start-up check.** When backups are configured, the worker logs `pg_dump --version` at start and logs an `error` when `pg_dump` is missing or older than the server's major version.

**A backup on demand.** The same code as a command in the release, `worker/dist/backup.js`, run with the same two env files as the services. It writes `<environment>/<UTC time>-<reason>.dump.age`, with reason `deploy`, `manual` or `nightly` (`--reason`; `nightly` only for plan B in "Verification"). Bundling follows the rule for server bundles (`scripts/server-bundles.test.ts`).

**Before every production deploy.** The deploy runs `worker/dist/backup.js --reason deploy` from the new release, on the SSH host, after the upload and before the migrations ("What a deploy does" in `infra/alwaysdata/README.md`, between steps 2 and 3). If the backup fails, the deploy stops with nothing changed, like a failed migration. `pnpm infra:deploy` gets `--skip-backup` for an emergency fix when B2 itself is down; the Deploy workflow has no such input _(author's call: a fix with a migration is the biggest risk we cause ourselves, so the workflow never skips)_. The step is decided by the environment, not by whether settings are present: production always backs up, and a production env file without the backup settings fails the deploy before anything changes; a staging deploy skips the step and says so _(author's call: a lost setting must not silently skip the backup; staging deploys on every merge and needs no such copy)_.

**Rollout order** of the first pull request (part 1 of "Order of work"): the maintainer does steps 1 to 3 of "Steps for the maintainer" before it is merged. After the merge, Deploy puts it on staging, which skips the backup; its job is waiting for approval of production. Provision must not start while that job waits ("Operating notes" in `infra/alwaysdata/README.md`: GitHub would cancel it), so the maintainer rejects the waiting production deployment, runs Provision with `apply` for production, and then runs Deploy by hand from `main` and approves production. The production deploy then finds the settings and makes its first backup.

### Storage at Backblaze B2

- **One bucket** in the EU region (Amsterdam), private, with **Object Lock on** (it can only be enabled when the bucket is made) and a **default retention of 35 days in compliance mode**: nobody, not even the account owner, can delete or overwrite an object within 35 days.
- **A lifecycle rule** hides every object after 35 days and deletes it a day later. Objects are not deleted before their lock ends, whatever the rule says.
- **Two application keys,** each limited to this bucket:
  - the **server key** of production, limited to the file name prefix `production/`, `writeFiles` only (plus what the S3 `PutObject` call turns out to need, never `deleteFiles`, `bypassGovernance` or `writeFileRetentions`), in production's env file;
  - the **read key**, `listFiles` and `readFiles` only, in the GitHub environment `backup-test` and in the vault.
- **Size.** At an estimated 5 to 20 MB per dump, 35 nightly copies plus those of deploys stay well under 2 GB: free. The builder measures the real dump size on a production run and puts it in "Verification".

### Encryption and keys

- **`age`** (`age-encryption.org`), a small, modern encryption tool with public-key encryption: the server encrypts with the public key (the recipient, `age1…`) and cannot decrypt. The worker uses the TypeScript implementation by the same author (npm `age-encryption`) or the `age` program; decrypting is done with the `age` program (`age --decrypt --identity <key file>`). The builder picks a key type that both sides support and proves the round trip in a test.
- **The private key** exists in three places: the maintainer's password vault (with emergency access for the second administrator, who exists: the maintainer, 5 December 2026), on paper, sealed, with the second administrator, and in the GitHub environment `backup-test` for the weekly restore test. The repository names no person: documents say "de tweede beheerder" and point to the vault.
- **The GitHub secret adds no new exposure:** GitHub already holds production's `DATABASE_PASSWORD`, which reaches the same data. The environment `backup-test` allows the branch `main` only, like `staging` and `production` _(author's call, told to the maintainer on 5 December 2026)_.
- **The second administrator** has emergency access to the vault, with the private key and the logins of B2, Alwaysdata and GitHub. On a migration night the maintainer restores; the runbook is written so that another developer can follow it. The keys ensure the data survives the maintainer dropping out, even when the restore itself waits for someone with the skills.

### Noticing that backups stopped

- **Sentry Crons** (production only). The job checks in with Sentry's cron monitor `database-backup` (`in_progress`, then `ok` or `error`), through the server SDK (`captureCheckIn` with a monitor configuration, so the code creates and updates the monitor; not `withMonitor`, which would report `error` on the first failure). The first failed attempt sends no check-in; the retry sends `ok` or `error`, so the alert comes when the retry fails too: schedule `0 3 * * *`, time zone Europe/Amsterdam, a margin of 45 minutes (room for the retry), a maximum run time of 20 minutes. A missed check-in (the worker is dead, the job is not scheduled), a run that is too long, or an `error` check-in makes a Sentry issue that mails the maintainer. The free plan's one monitor is for production; staging's runs send no check-ins. Sentry's free Developer plan includes one cron monitor (Sentry's pricing page). Without `SENTRY_DSN` it does nothing.
- **A failed run** is also an `error` line, so a Sentry issue in `padvinder-server`.
- **The weekly restore test** fails when the newest nightly backup of production is older than 26 hours (see below), which catches a stop even if Sentry does not.
- **Alwaysdata's daily dumps** are not monitored by us.

### The weekly restore test

A GitHub Actions workflow, `backup-restore-test.yml`, every Monday early morning and by hand (`workflow_dispatch`), in the environment `backup-test`. It runs a script in `scripts/` that also runs locally with the same settings:

1. Lists `production/` with the read key and takes the newest `-nightly` object, so a deploy's or a manual backup (which may hold a damaged state) neither hides a stopped nightly backup nor is tested instead. Fails when it is older than 26 hours.
2. Downloads and decrypts it with the private key from the secret (written to a file of mode 600 in the runner's temporary directory, removed at the end).
3. Restores it into a fresh PostGIS container of the same image as development (`imresamu/postgis:18-3.6-bookworm`) and the same locale, **with the restore script of the runbook**, as a user without superuser rights into a database where PostGIS is already installed, as on Alwaysdata, so the test proves the procedure.
4. Checks: the restore exits 0; Drizzle's migrations table in the backup lists the same migrations as the repository's `packages/db/drizzle`, or a prefix of them (a migration merged but not yet deployed); `organizations`, `users` and `species` are not empty.
5. Prints only: the backup's time, its size, the number of restored tables, and pass or fail.

**The log is public.** `pg_restore` can print a row of data in an error (`COPY … line n: …`), so the script never prints `pg_restore`'s stderr; it prints the number of error lines only. Nothing of the restored database leaves the runner: no artifact, no upload, no cache. A failed scheduled run mails the maintainer (GitHub's notification for scheduled workflows).

### Restoring the database

Added to `docs/emergency-procedures.md` as "Restore the database from a backup", host-independent like the rest of that file; how to reach the database and stop the services on Alwaysdata stays in `infra/alwaysdata/README.md`. The procedure:

1. **Decide.** Restore only when data is damaged or gone (a bad migration, data removed by mistake, the account lost). A service or database that is down at Alwaysdata is not a reason: wait, restart, and follow "An outage on a migration night".
2. **Stop writes:** turn off the environment's API and worker. Phones keep their checks in the queue meanwhile.
3. **Keep the damaged state:** make a backup on demand (`--reason manual`) first, so nothing written after the chosen backup is thrown away for good.
4. **Choose the backup:** the newest taken before the damage. The deploy time, Sentry and the service logs tell when the damage began.
5. **Download and decrypt** it on a trusted machine (the maintainer's laptop): the B2 web interface or its command-line tool with the read key, then `age --decrypt`.
6. **Restore** with the restore script (`scripts/`, the same one the weekly test uses), only into an empty database with PostGIS and the old database's locale, with the database user's rights (no superuser). The script refuses a database that is not empty: `pg_restore --clean` drops only what the backup holds, so a table that a newer migration added would stay and break step 7 (the maintainer, 6 December 2026). On Alwaysdata: delete the environment's database in the panel, then run Provision with `apply`, which creates it again with its locale and PostGIS ("Operating notes" in `infra/alwaysdata/README.md`). The exact commands are tried on staging during the build, with a backup of staging.
7. **Migrate.** If a release caused the damage, switch back to the previous release first ("Rollback" in `infra/alwaysdata/README.md`). Then run the migrations of the release that will run (`api/dist/migrate.js`), because a backup from before a migration lacks it. The next steps use that release's tool, so they come after the migrations.
8. **Mark the restore:** `api/dist/admin.js mark-restored --backup-taken-at <time of the backup>` (see "Phones resend after a restore").
9. **Redo account deletions** made after the backup. The list comes from the audit log of the damaged state (step 3): `deleteAccount` writes an `account.deleted` entry for every deletion (by the person, by a platform admin, or automatically), with the user's ID. On the trusted machine, the restore script restores that backup into a local container (as the weekly test does, but keeping it), and `pnpm admin deleted-accounts-since --since <time of the chosen backup>` against it prints the IDs (a new command; the private key never goes to the server). On the server, `api/dist/admin.js delete-account --user-id <id>` deletes each one (a new command, the same `deleteAccount` with the system as actor). When a deletion is refused (the restore brought back a role the person had handed over: `last_coordinator`, `last_organization_admin`, `last_platform_admin`), the command stops and prints the blocker, with no override; the maintainer gives the role to the person the coordinators name, then runs it again _(author's call)_. Fallback when the damaged state could not be saved: the API's "Account deleted" log line with the user's ID (the builder adds it if missing), for as long as Alwaysdata keeps the service logs.
10. **Start** the API and worker; `/api/health` answers `ok`.
11. **Tell the coordinators** (message 3 in "An outage on a migration night").
12. **Write down** when and why, in the issue about the incident.

If B2 cannot be reached, Alwaysdata's own daily dump is the fallback: restore it in the panel (Advanced, Restore a backup), then steps 7 to 12.

**The yearly drill.** Every January, before the feature freeze, the maintainer follows this procedure and times it, in two halves because staging has no backup _(the orchestration session, 6 December 2026)_: the key path with production's newest nightly backup, restored into a local container, and the host path with a dump of staging's own data restored into staging's emptied database. It also checks that the weekly restore test is still enabled in GitHub (see "Known limits"). The yearly rotation issue (`rotation-reminder.yml`) gets a line for it.

### Phones resend after a restore

**On the server.**

- A table `data_restores`: `id` (UUIDv7, made by the server: not a field write), `restored_at`, `backup_taken_at`. Rows are only added, by `mark-restored`, which also writes an audit entry `data.restored` with the system as actor.
- `GET /api/me` gains `dataRestore: { id, backupTakenAt } | null`, from the newest row. Adding a field is backward compatible.

**In the app.**

- **The kept log.** When a field write leaves the queue after a 2xx, the app keeps a copy (its request, `accountId`, the time it was first queued, and the server's time of the answer, from the response's `Date` header, so a wrong phone clock does not matter) in a new object store of the queue's IndexedDB database (`padvinder-field-queue`), with its own format version (the queue's rule: a new format adds a version). A separate store, not a `sentAt` field on the queue's items (the maintainer, 6 December 2026): the sender, the count "{n} controles nog te versturen" and the sheet of refused items read the queue's store as "what is waiting" and stay as slice 4 built and tested them. Moving an item from the queue to the kept log is one IndexedDB transaction over both stores. The safety clearance does not go through the queue: when its direct request succeeds, the app writes a copy into the kept log the same way, so a clearance passed after the backup comes back before the round that needs it.
- **14 days.** Copies older than 14 days after sending are removed when the app starts and after each send.
- **The marker.** Per account, the app stores the last `dataRestore.id` it saw, in the same IndexedDB database. The first time it sees one (or `null`) it only stores it. When it changes, the app sends again every kept copy of that account answered after `backupTakenAt` minus 10 minutes (server times on both sides), in the order they were first queued. Copies the backup already holds are not sent, which avoids predictable refusals (`check_locked` on old changes). The replay waits while the person has a running round (`GET /api/me/running-round`), because a replayed round start would end it; message 3 asks people to open the app, usually at home. The replay is its own loop that shares the queue's `send`, its Web Lock and `classifyAnswer`, but not its refusal handling: it never writes to the queue's store, and stores the new ID only after the whole replay, so a replay cut short by a closed app runs again next time. Idempotency makes the second run harmless.
- **Visible in the connection bar** (the maintainer, 6 December 2026), like normal sending: "Versturen…" with the subtitle "{n} controles opnieuw versturen" ("1 controle opnieuw versturen"), counting the checks among the copies still to resend. Without a connection, the bar's offline state shows the same subtitle. The bar disappears when the replay is done. Message 3 of "An outage on a migration night" asks people to open the app, so they see that it happens.
- **The request is sent unchanged,** with its original `observedAt` and `startedAt`. A check lost in the restore gets a new `received_at`, the time of the replay, and with it a new 24-hour window for changes (it counts from `received_at`). Accepted, with no replay flag on the row _(author's call)_: `data_restores` tells when a restore happened, so an analysis can tell a replayed check (observed before a restore, received after it) from a wrong phone clock.
- **Answers to a replay.** 2xx is done; what the queue retries is retried; a refused replay (for example 409 `check_locked`, or a membership that the restore took away) is not shown to the person: the app reports the count and the codes once per replay through `captureHandledError`, without the requests' content, so the maintainer can follow up by hand.

### An outage on a migration night

Added to `docs/emergency-procedures.md` as "An outage on a migration night".

**What volunteers can do.** A round that is already open keeps working without the server, and its checks wait in the queue (slice 4 design). Starting a round needs the server (the maintainer, 3 December 2026). Whoever cannot start helps the animals out anyway and writes down what they find; the coordinator collects the notes and keeps them. Those notes do not enter PadVinder: that evening's checks are missing from the data, without a made-up time (the maintainer, 5 December 2026; a "late check" may come later).

**What the maintainer does.** Find out what is down: `/api/health`, the uptime monitor, Alwaysdata's status page and panel, Sentry. Then:

- **The services are down:** restart them (`pnpm infra:services --environment production --restart`, or the panel). If a deploy caused it, follow "Rollback" in `infra/alwaysdata/README.md`.
- **The database is down at Alwaysdata:** wait for Alwaysdata; do not restore. Phones keep their checks.
- **Data is damaged or gone:** "Restore the database from a backup".
- **The account is gone:** "On another host" in `infra/alwaysdata/README.md`, with the newest backup from B2.

**Messages for the coordinators to post in the WhatsApp groups.** The maintainer sends them to the coordinators; the coordinators post them.

1. At the start of an outage:
   > PadVinder werkt op dit moment niet. Ben je al met een ronde bezig? Ga gewoon door en sluit de app niet. Je controles blijven op je telefoon en PadVinder verstuurt ze vanzelf als het weer werkt. Kun je geen ronde starten? Help de dieren uit de put en schrijf op wat je vond: welke put, hoe laat, welke soort, hoeveel en levend of dood. Stuur een foto van je briefje naar je coördinator. We laten weten als PadVinder weer werkt.
2. When it works again, without a restore:
   > PadVinder werkt weer. Open de app, dan verstuurt hij je controles.
3. When it works again after a restore:
   > PadVinder werkt weer. Heb je de afgelopen twee weken putten gecontroleerd? Open dan de app op je telefoon en log in als hij daarom vraagt. De app stuurt je controles dan nog een keer, zodat er niets ontbreekt.

### Export in v1

No new export (the maintainer, 5 December 2026). The line "Gegevensexport en back-up | Beheerder | v1" of the plan's rights table is met by:

- **"Download putten"** for organization admins (existing, without names);
- **the backups**, which the maintainer holds: also the exit copy the plan's risk table asks for ("volledige export in gangbare formaten"), because a custom-format `pg_dump` loads into any PostgreSQL 18 with PostGIS 3.6.

An organization that wants its data before slice 17 asks the maintainer, who delivers it by hand from the database or a restored backup, without names of people (AGENTS.md, "Multi-tenancy, permissions and privacy").

### Privacy

- **What a backup holds:** everything in the production database, including names, email addresses, phone numbers and the locations of drains and checks. It is encrypted before it leaves Alwaysdata.
- **Retention:** 35 days at B2, 7 days at Alwaysdata. A deleted account is gone from every backup within 35 days. Backups are locked and cannot be cleaned earlier, also not on request; the privacy statement says so ("Een verwijderd account staat nog tot 35 dagen in de back-ups").
- **After a restore** account deletions made after the backup are redone (step 9 of the procedure), so a restore never brings back an account its owner deleted.
- **Issue #1** gets: the data processing agreement with Backblaze (its EEA DPA with standard contractual clauses), and the retention of backups as above. The maintainer updates the issue.

### Settings and secrets

**Production's env file** (written by provisioning; staging's has none of these lines):

| Variable                      | What                                                                   |
| ----------------------------- | ---------------------------------------------------------------------- |
| `BACKUP_S3_ENDPOINT`          | The bucket's S3 endpoint at B2 (`https://s3.<region>.backblazeb2.com`) |
| `BACKUP_S3_REGION`            | The region part of it                                                  |
| `BACKUP_S3_BUCKET`            | The bucket name                                                        |
| `BACKUP_S3_ACCESS_KEY_ID`     | The server key's ID                                                    |
| `BACKUP_S3_SECRET_ACCESS_KEY` | The server key                                                         |
| `BACKUP_AGE_RECIPIENT`        | The public key (`age1…`)                                               |

All are GitHub secrets of the environment `production` only, so they stay out of public logs. Provisioning requires them for production and refuses an env file without them, with the same checks on characters as the other values; it checks that the recipient looks like an `age` public key. The environment `backup-test` holds `BACKUP_S3_ENDPOINT`, `BACKUP_S3_REGION`, `BACKUP_S3_BUCKET`, the read key's ID and key, and `BACKUP_AGE_IDENTITY` (the private key).

**Rotation** (rows in "Rotation schedule" of `infra/alwaysdata/README.md`): the B2 keys every January, together with the others, and at once on suspicion. The `age` key pair not on a schedule: on suspicion, make a new pair, set the new recipient, Provision with `apply`, restart; keep the old private key until the last backup encrypted with it has expired (35 days).

**The container image** (`infra/container/Dockerfile`) gets the PostgreSQL 18 client (from PostgreSQL's own Debian repository), so backups keep working on another host; the smoke test checks `pg_dump --version` is 18 or newer.

### Tests

Per AGENTS.md, "Tests":

- **The backup job,** against a real PostgreSQL with PostGIS and a fake S3 server (a small HTTP server in the test, no new service): a run uploads one object under the environment's prefix that decrypts with the test's private key and restores into a second test database with the same rows; a failing `pg_dump`, a refused upload and missing settings log what they should and never a value; a run never overlaps the next; with no settings the job is not registered. CI needs a `pg_dump` 18 client on the runner (or through the PostGIS image); the builder picks.
- **The deploy's backup step** in the fake host test (`pnpm test:fake-host`): a failing backup stops the deploy before the migrations; a production env file without the settings stops it; staging skips it; `--skip-backup` skips it.
- **Check-ins:** only production sends them; a first failure sends none, a failed retry sends `error`.
- **Provisioning:** both environments require the backup secrets and get them in their env file.
- **`mark-restored`, `deleted-accounts-since` and `delete-account --user-id`:** the row, the audit entry, `dataRestore` in `GET /api/me` (raw JSON); the IDs from a dump's audit log after a given time; the deletion as by `deleteAccount`, and a blocked one stopping with its blocker.
- **The restore script** against a test database, and the weekly workflow's checks (too old, wrong migrations, empty tables) as unit tests of the script; its output holds no row data.
- **The app:** Vitest for the kept log (kept after 2xx, the clearance kept, removed after 14 days, per account), the marker (first sight stores only, a change replays in order only the copies answered after `backupTakenAt` minus 10 minutes, a running round makes it wait, a cut-short replay runs again, refused replays reported once without content and never in the refused sheet). Playwright: a phone records checks, the test empties those rows and runs `mark-restored`, the app comes to the front, the bar shows "controles opnieuw versturen", and the checks are back, once each. The connection bar's story gets the replay state.

## Steps for the maintainer

Before the build can be tried on production; none of them in the repository:

1. **Backblaze B2:** an account on the project's own administration address, with two-factor login. The bucket in the EU region, private, Object Lock on, default retention 35 days in compliance mode, and the lifecycle rule (hide after 35 days, delete a day later). The two application keys, limited to that bucket: a server key for `production/` and the read key. Accept the EEA data processing agreement.
2. **`age` keys:** on your own machine, `age-keygen -pq=false -o padvinder-backup.key` (an X25519 key; since age 1.3 a plain `age-keygen` makes a post-quantum key, which the `age` program of Debian 12 and Ubuntu 24.04 cannot open: found by the maintainer, 6 December 2026). The public key (the `age1…` line it prints) becomes `BACKUP_AGE_RECIPIENT`; the file goes into the vault, on paper to the second administrator, and into `BACKUP_AGE_IDENTITY`. Then remove the file from the machine.
3. **GitHub:** the backup secrets in the environment `production` only; a new environment `backup-test` (branch `main` only) with its secrets.
4. **Rollout** of the first pull request as in "Rollout order" under "The backup job".
5. **Sentry:** check that an issue of the cron monitor `database-backup` mails you (the alert rules of `padvinder-server`).
6. **Issue #1:** add the Backblaze agreement and the retention of backups.
7. **The first drill,** in two halves ("The yearly drill"), before the season.

## Verification

Rows for "Verification" in `infra/alwaysdata/README.md`:

- The worker on the service machines finds `pg_dump` 18 (its start-up line). If not: plan B, a scheduled task of Alwaysdata on the SSH host running `worker/dist/backup.js --reason nightly` every night at 03:00, created by provisioning (`/v1/job/` in Alwaysdata's API), with the same cron monitor.
- The first nightly backup arrives in B2 and Sentry shows the monitor's check-ins.
- The server key cannot delete: deleting an object with it is refused; with the owner's login it is refused within 35 days too.
- The size of one dump, and the worker's peak memory during a run, next to the other services.
- The deploy's backup step on the SSH host.
- The weekly restore test passes on GitHub's runner.
- The first drill on staging, with its duration.

## Order of work

1. **Backups:** the job, `backup.js`, the settings, provisioning, the deploy step, the container's client, Sentry Crons, the README and rotation rows, and AGENTS.md (the row "Extra backups" becomes nightly, all year, to Backblaze B2, Decided; "The second backup location" leaves "Open technical points"). This alone makes backups exist; it goes first.
2. **Restore:** the restore script, the weekly workflow, `data_restores`, `mark-restored`, `deleted-accounts-since`, `delete-account --user-id`, the deletion log line, `dataRestore` in `GET /api/me`, and the two procedures in `docs/emergency-procedures.md`.
3. **The app:** the kept log and the replay. It touches the field queue of slice 4, so it starts after slice 4's app work is merged.

All three before the feature freeze (about 1 February 2027).

## Known limits

- **What only the server knew** since the last backup (at most a day) is lost: new accounts, membership requests and decisions, administration changes (drain imports, transects, species), passkeys, sessions. People redo them; logged-out people log in again.
- **A phone** that was lost, reset or cleared, or not opened within 14 days after a restore, cannot resend.
- **A new account made after the backup** comes back under a new ID when the person logs in again; the copies its phone kept belong to the old ID and are not sent.
- **Replays the server refuses** (for example a membership lost in the restore) are reported to Sentry, not repaired.
- **The weekly restore test can be switched off by GitHub** after 60 days without activity in the repository, as any scheduled workflow in a public repository. Sentry's cron monitor still watches the nightly backup; the yearly drill checks that the test is still enabled.
- **Mails** that were queued at the time of the backup and sent after it may be sent again after a restore.
- **Paper notes** from an outage do not enter PadVinder.
- **The drill without a staging backup:** two halves, the key path with production's newest nightly backup in a local container and the host path with a dump of staging's own data (the orchestration session, 6 December 2026; the maintainer can change it in review).

## Left to the builder

- The S3 client (small, pinned exactly, added as a direct dependency of the worker) and whether the run streams or uses a temporary file.
- The `age` implementation in the worker and the key type, proven by a round trip with the `age` program.
- The exact `pg_dump` and `pg_restore` options and the restore into an empty database without superuser rights, tried on staging.
- The schedule time of the weekly workflow, and how CI gets a `pg_dump` 18 client.
- The kept log's store name and record shape, within the queue's format rule.
