# Emergency procedures

Procedures for when the application itself offers no way back. They do not depend on the host: each one says what to run in the environment's database or with the administration tool, not how to get there. How to open a database session on a host is in that host's README; for Alwaysdata, "Operating notes" in `infra/alwaysdata/README.md`.

Work in the database of the environment you mean, and only there: production and staging have separate databases.

## The last platform admin lost all passkeys

A platform admin who lost every passkey (a lost phone, a wiped laptop) is normally repaired by another platform admin, who removes their passkeys on the page Hoofdbeheerders (Verwijder toegangssleutels). When nobody else can do that, because they are the only platform admin of the environment or every other one lost theirs too, the database is the only way back: no page and no endpoint lets someone remove their own passkeys without a passkey, and that is on purpose.

1. **Open a database session** on that environment's database (see the host's README).
2. **Find the user by their whole address.** Check the address carefully, letter by letter: the next statement deletes the passkeys of whoever it names.

   ```sql
   select id from users where email = '<adres>' and deleted_at is null;
   ```

   It must give exactly one row. Addresses are stored trimmed and in lower case, so type it that way. With no row, stop: check the address again with the person, letter by letter, and run the `select` again. Never run the next statement with an empty or guessed ID.

3. **Delete that user's passkeys,** with the ID from step 2, in one statement:

   ```sql
   delete from passkeys where user_id = '<id>';
   ```

   It answers `DELETE <n>`, the number of passkeys removed. The sessions are not touched: one confirmed with an old passkey stays confirmed until its window ends (at most 24 hours).

4. **Only when a device may be in someone else's hands** (a stolen phone, a laptop left behind), log the person out everywhere, in the same database session, with the same ID. This is what the portal's reset does:

   ```sql
   delete from sessions where user_id = '<id>';
   ```

   Taking away only the confirmation of the sessions is not enough: a confirmed session is always young enough to add a first passkey, so a device in someone else's hands could add one of its own after step 3.

   Then close the database session.

5. **Log in with a code** from the mail, in the portal, and **add a new passkey as a first one** (Profiel, Toegangssleutels, Maak een toegangssleutel). Do it within a day of that login: a first passkey needs a session at most one day old. After a day, log out and log in with a new code first.

This writes no audit entry and sends no mail: the statements go around the application, and the audit log records only what the application does. Write down yourself when and why you did it (in the maintainer's checklist or the issue about the incident). The new passkey writes its own `passkey.added` entry and sends its mail as usual.

## Restore the database from a backup

Use this when data is damaged or gone and the application offers no way back. It replaces the environment's whole database with a backup from B2 (production) or with a dump you made yourself. What only the server knew since that backup is lost ("Known limits" in `docs/superpowers/specs/2026-12-05-export-and-backup-design.md`), and phones send their recent checks again afterwards. The commands run on a trusted machine (the maintainer's laptop) and, where it says so, on the server. How to reach the host is in that host's README; for Alwaysdata, "Operating notes" in `infra/alwaysdata/README.md`.

Have these ready: a private folder outside the checkout, made once with `mkdir -m 700 ~/padvinder-restore` (`pnpm restore:backup` is a root script, so a relative path would put a decrypted production dump inside the repository's checkout; every file below goes in that folder, by absolute path), the read key of the B2 bucket and the `age` private key (the maintainer's password vault; the second administrator has emergency access and a sealed paper copy), and `age`, Docker and pnpm on the trusted machine. Docker needs internet access: `pnpm restore:backup` builds its PostGIS image (`infra/postgis/Dockerfile`) first, which takes a few minutes on the first run.

1. **Decide.** Restore only when data is damaged or gone: a bad migration, data removed by mistake, the account lost. A service or database that is down at the host is not a reason. Wait, restart, and follow "An outage on a migration night".
2. **Stop writes:** turn off the environment's API and worker (Alwaysdata: `pnpm infra:services --environment <env> --disable`). Phones keep their checks in the queue meanwhile.
3. **Keep the damaged state.** Make a backup on demand first, so nothing written after the backup you choose is thrown away for good. On the server: server commands run from the release directory of the environment, with the release's Node and the environment's env file (`<env file>` below); how to get there is in the host's README (Alwaysdata: "Operating notes" in `infra/alwaysdata/README.md`, the item "Server commands of the runbook"). The command is `node --env-file=release.env --env-file=<env file> worker/dist/backup.js --reason manual`. It lands in B2 as `…-manual.dump.age`. Skip this step only when the database cannot be reached at all; step 9 then falls back to the logs.
4. **Choose the backup:** the newest taken before the damage. The time of the deploy, Sentry and the service logs tell when the damage began. A deploy's backup (`…-deploy…`) holds the state right before that deploy's migrations. The time is in the object key: `production/20270312T020000Z-nightly.dump.age` was taken at 2027-03-12T02:00:00Z.
5. **Download and decrypt** on the trusted machine. Download the object with the read key: B2's web interface, or `aws s3 cp` or `b2` with the read key. Then decrypt:

   ```sh
   age --decrypt --identity <key file> --output ~/padvinder-restore/backup.dump <object>
   ```

   Keep the key file in `~/padvinder-restore` too. Remove it and the dump when you are done: the dump holds personal data.

6. **Get an empty database with PostGIS and the locale of the old one** (the host's README says how; on Alwaysdata, "Restoring a database" in "Operating notes"). The script refuses a database that is not empty: `pg_restore --clean` drops only what the backup holds, so a table that a newer migration added would stay and break step 7. Then restore, with the database user's rights (no superuser):

   ```sh
   read -rs RESTORE_DATABASE_URL && export RESTORE_DATABASE_URL
   pnpm restore:backup --file ~/padvinder-restore/backup.dump --database-url-env RESTORE_DATABASE_URL
   ```

   `RESTORE_DATABASE_URL` is the database's URL with its password, read with `read -rs` so it stays out of the shell history and out of any argument. The restore is one transaction: it lands completely or not at all. A failure prints the number of error lines, never the lines (they can hold a row of data). Fix the cause or ask for a new empty database; do not go on. A database whose PostgreSQL is older than the backup's is refused before anything changes, with both versions.

7. **Migrate.** When a release caused the damage, switch back to the previous release first ("Rollback" in `infra/alwaysdata/README.md`). A rollback is a deploy: it turns the services on and runs its own migrations, so turn them off again right after it (Alwaysdata: `pnpm infra:services --environment <env> --disable`) and before anything else of this step and steps 8 and 9. Then run the migrations of the release that will run, because a backup from before a migration lacks it: `node --env-file=release.env --env-file=<env file> api/dist/migrate.js migrations`. The next steps use that release's tool, so they come after the migrations.
8. **Mark the restore,** so the phones know to send their recent checks again. Give the time of the backup, taken from its object key, in ISO 8601 with an offset (`20270312T020000Z` is `2027-03-12T02:00:00Z`):

   ```sh
   node --env-file=release.env --env-file=<env file> api/dist/admin.js mark-restored --backup-taken-at 2027-03-12T02:00:00Z
   ```

   It prints the ID of the new record and refuses a time in the future.

9. **Redo the account deletions** made after the backup, so a person who deleted their account does not come back. The list comes from the audit log of the damaged state (step 3): every deletion writes an `account.deleted` entry with the user's ID. On the trusted machine:
   1. Download and decrypt the backup of step 3 as in step 5, and restore it into a local container, kept:

      ```sh
      pnpm restore:backup --file ~/padvinder-restore/damaged.dump --container <name>
      ```

      It prints the container's `DATABASE_URL`.

   2. Print the IDs of the accounts deleted since the backup you chose:

      ```sh
      DATABASE_URL=<printed URL> pnpm admin deleted-accounts-since --since 2027-03-12T02:00:00Z
      ```

   3. On the server, for each ID:

      ```sh
      node --env-file=release.env --env-file=<env file> api/dist/admin.js delete-account --user-id <id>
      ```

      It prints `changed`, or `unchanged` when the account is already gone, so the whole list can be run again.

   4. Remove the container and the decrypted files.

   **A blocker.** When the restore brought back a role the person had handed over (the last coordinator, the last organization admin, the last platform admin), the command stops, deletes nothing and prints the blocker with the IDs of the working group or organization. There is no override. Give the role to the person the coordinators name (`pnpm admin grant-coordinator` and the like, "Administration tool" in `infra/alwaysdata/README.md`), then run the same command again.

   **Fallback** when the damaged state could not be saved in step 3: the API's log line "Account deleted" holds the user's ID. Take the IDs of the days since the backup from the service logs, for as long as the host keeps them, and run `delete-account` for each.

10. **Start** the API and worker (Alwaysdata: `pnpm infra:services --environment <env> --enable`). `/api/health` answers `ok`.
11. **Tell the coordinators** with message 3 of "An outage on a migration night".
12. **Write down** when and why, in the issue about the incident, with the time of the backup you restored.

**When B2 cannot be reached,** the host's own daily dump is the last resort. On Alwaysdata: restore it in the panel (Advanced, Restore a backup), then do steps 7 to 12. It is older and may be a day behind; step 8 then takes the dump's time.

### The yearly drill

Every January, before the feature freeze around 1 February, the maintainer follows this procedure once and times it. Only production is backed up, so staging has no backup to restore. The drill therefore has two halves, each timed, with no production data on staging and no new key (decided 6 December 2026):

1. **The key path,** with production's newest nightly backup. Download it with the read key and decrypt it with the `age` private key on the laptop (step 5). Restore it into a local container with `pnpm restore:backup --file ~/padvinder-restore/backup.dump --container <name>`. It prints a `DATABASE_URL`. On the laptop, run `DATABASE_URL=<printed URL> pnpm db:migrate` and `DATABASE_URL=<printed URL> pnpm admin mark-restored --backup-taken-at <time>` (steps 7 and 8; a `DATABASE_URL` set in the environment wins over `.env`). Check that organizations, users and species are not empty: `docker exec <name> psql -U restorer -d padvinder -tAc 'select count(*) from organizations'`, and the same for `users` and `species`. Then `docker rm -f <name>` and remove the decrypted file.
2. **The host path,** on staging with staging's own data. Make a dump of staging's database on the host, in the format the backup uses (custom format, gzip, the same options as `PG_DUMP_ARGS` in `apps/worker/src/backup/run-backup.ts`; no upload) and copy it to `~/padvinder-restore/staging.dump` on the laptop. Stop staging's services first (step 2), then empty staging's database (step 6), restore with `pnpm restore:backup --file ~/padvinder-restore/staging.dump --database-url-env RESTORE_DATABASE_URL` from the laptop, run the migrations and `mark-restored` (steps 7 and 8), and start the services again (step 10); `/api/health` answers `ok`. Alwaysdata's commands are in `infra/alwaysdata/README.md`, "Operating notes".

The drill also checks that the workflow Backup restore test is still enabled in GitHub (Actions): GitHub switches off scheduled workflows after 60 days without activity in the repository. Record the result and the two durations in "Verification" of `infra/alwaysdata/README.md`. The yearly rotation issue (`rotation-reminder.yml`) has a line for it.

## An outage on a migration night

Use this when PadVinder does not work during the migration season and volunteers are in the field.

**What volunteers can do.** A round that is already open keeps working without the server, and its checks wait in the queue. Starting a round needs the server. Whoever cannot start helps the animals out anyway and writes down what they find. The coordinator collects the notes and keeps them. Those notes do not enter PadVinder: that evening's checks are missing from the data, without a made-up time.

**What the maintainer does.** Find out what is down: `/api/health`, the uptime monitor, the host's status page and panel, Sentry. Then:

- **The services are down:** restart them (Alwaysdata: `pnpm infra:services --environment production --restart`, or the panel). When a deploy caused it, follow "Rollback" in `infra/alwaysdata/README.md`.
- **The database is down at the host:** wait for the host. Do not restore. Phones keep their checks.
- **Data is damaged or gone:** "Restore the database from a backup".
- **The account is gone:** "On another host" in `infra/alwaysdata/README.md`, with the newest backup from B2.

**Messages for the coordinators to post in the WhatsApp groups.** The maintainer sends them to the coordinators; the coordinators post them.

1. At the start of an outage:

   > PadVinder werkt op dit moment niet. Ben je al met een ronde bezig? Ga gewoon door en sluit de app niet. Je controles blijven op je telefoon en PadVinder verstuurt ze vanzelf als het weer werkt. Kun je geen ronde starten? Help de dieren uit de put en schrijf op wat je vond: welke put, hoe laat, welke soort, hoeveel en levend of dood. Stuur een foto van je briefje naar je coördinator. We laten weten als PadVinder weer werkt.

2. When it works again, without a restore:

   > PadVinder werkt weer. Open de app, dan verstuurt hij je controles.

3. When it works again after a restore:

   > PadVinder werkt weer. Heb je de afgelopen twee weken putten gecontroleerd? Open dan de app op je telefoon en log in als hij daarom vraagt. De app stuurt je controles dan nog een keer, zodat er niets ontbreekt.
