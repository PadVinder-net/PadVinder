# Deployment and provisioning on Alwaysdata

PadVinder runs on one Alwaysdata account (Plus Small: 1 CPU, 1 GB RAM) with two environments, `production` and `staging`. This directory holds the scripts that set up the account (provisioning) and put a release live (deploy). They run from GitHub Actions, or locally by the maintainer.

The repository is public. Nowhere in it, in a workflow log or in a pull request may the account name, an IP address, a password or a key appear. This file writes the account name as `<account>`; the scripts mask it as `<account>` in their output.

Sources for Alwaysdata's behavior: the [API usage](https://help.alwaysdata.com/en/docs/development/api/usage/), [tokens](https://help.alwaysdata.com/en/docs/admin-billing/profile/tokens/), [services](https://help.alwaysdata.com/en/docs/web-hosting/services/), [PostgreSQL](https://help.alwaysdata.com/en/docs/web-hosting/databases/postgresql/), [login details](https://help.alwaysdata.com/en/docs/technical-specifications/login-details/) and [external addresses](https://help.alwaysdata.com/en/docs/web-hosting/sites/use-external-addresses/) help pages, and the API reference at `https://api.alwaysdata.com/v1/<resource>/doc/`.

## What runs where

| Thing              | Production                                  | Staging                                             |
| ------------------ | ------------------------------------------- | --------------------------------------------------- |
| Address            | `https://padvinder.net`                     | `https://staging.padvinder.net`                     |
| Site               | `padvinder.net`, reverse proxy, Force HTTPS | `staging.padvinder.net`, reverse proxy, Force HTTPS |
| API service        | `padvinder-api (production)`, port 8300     | `padvinder-api (staging)`, port 8301                |
| Worker service     | `padvinder-worker (production)`             | `padvinder-worker (staging)`                        |
| Database and user  | `<account>_production`                      | `<account>_staging`                                 |
| Env file on server | `padvinder/production/.env`                 | `padvinder/staging/.env`                            |
| `ALLOWED_ORIGINS`  | `https://padvinder.net`                     | `https://staging.padvinder.net`                     |
| GitHub environment | `production` (deploys need approval)        | `staging`                                           |

Shared by both environments:

- **SSH user:** the account's main SSH user, named like the account (`<account>`), on `ssh-<account>.alwaysdata.net` port 22. Alwaysdata creates it with the account. Provisioning and deploys log in with it, so it owns the releases, `current` and the env files, like everything else on the account, and the services run as it: each service names it in `ssh_user`, which the API requires. Provisioning creates no SSH user and does not change this one: it only looks up its id (the SSH user whose name equals the account name), and stops before any change when there is none or more than one. Its keys, and whether it accepts a password, are set in the panel. Why no separate deploy user: Alwaysdata SSH users are not chrooted, so every SSH user reaches the whole account and a second one isolates nothing, and several SSH users cause file-rights problems ([SSH troubleshooting, rights](https://help.alwaysdata.com/en/docs/web-hosting/remote-access/ssh/troubleshooting/#rights)).
- **Database server** `postgresql-<account>.alwaysdata.net`, port 5432. Never pgBouncer on 5433: it breaks `LISTEN`/`NOTIFY`. Each database has encoding `UTF8`, locale `C.UTF-8` and only the `postgis` extension. The migrations refuse a database with another encoding or locale, so a wrong one stops the first deploy before anything is written.
- **Services** listen on `::` (Alwaysdata services are reachable over IPv6 only, at `services-<account>.alwaysdata.net`, ports 8300–8499). Each site is a reverse proxy to its API service. The API serves the mobile app under `/app/`, the portal under `/` and itself under `/api/`. Let's Encrypt certificates for the site addresses are made and renewed by Alwaysdata on its own.
- Each service gets `NODEJS_VERSION=24` in its environment and nothing else there. Everything else comes from the env file.
- **Mail** leaves from two places: the API sends the login codes, the request mail and the decision mails itself, and the worker sends the queued mails (adding people, invitations, a new organization admin or first coordinator), one at a time. Both read the mail settings from the same env file, and both refuse to start without `PUBLIC_ORIGIN`, `SMTP_HOST`, `SMTP_PORT` and `MAIL_FROM`. The queue lives in the environment's own database (pg-boss), so production and staging never send each other's mails.

A service's command, run in `padvinder/<env>/current`:

```sh
node --env-file=release.env --env-file=../../.env api/dist/main.js   # worker: worker/dist/main.js
```

The working directory `current` resolves to `releases/<name>`, so `../../.env` is `padvinder/<env>/.env`. The migrations run from the new release directory with the same `../../.env`, so services and migrations read one file, wherever the account's home is.

Alwaysdata restarts a service by sending `SIGTERM` and starting it again once it has exited (confirmed 22 November 2026; its documentation suggests `SIGHUP`). The API and the worker shut down cleanly on it, within about a second, and are back within about two. They also handle `SIGHUP`. Services run on servers other than the SSH server, so `ps` over SSH does not show them.

### Server layout

Relative to the account home `/home/<account>`:

```
padvinder/
  <env>/
    .env                               mode 600, written only by provisioning
    releases/
      20261121T120000Z-1a2b3c4/         one directory per deploy: <UTC time>-<short commit>
    current -> releases/<name>          the live release, switched atomically
```

A release directory is the unpacked `padvinder-release.tar.gz` (see "Release" in `docs/agents/development.md`). Each deploy keeps the 5 newest releases plus whatever `current` points at, and removes the rest. Unchanged files are hard-linked from the previous release, so `node_modules` is stored once.

The env file holds `DATABASE_URL` (with the password), `API_HOST=::`, `API_PORT`, `ALLOWED_ORIGINS`, `LOG_LEVEL=info`, `PADVINDER_ENVIRONMENT` (`production` or `staging`), `SENTRY_DSN` and `SENTRY_BROWSER_DSN` (see "Sentry"), the six `BACKUP_` settings of the nightly backup (`BACKUP_S3_ENDPOINT`, `BACKUP_S3_REGION`, `BACKUP_S3_BUCKET`, `BACKUP_S3_ACCESS_KEY_ID`, `BACKUP_S3_SECRET_ACCESS_KEY`, `BACKUP_AGE_RECIPIENT`; see "Making each value"), and what login and mail need (the API and the worker read the same file): `PUBLIC_ORIGIN` (the address in the table above), `AUTH_SECRET`, `SMTP_HOST` (`smtp-<account>.alwaysdata.net`), `SMTP_PORT=465`, `SMTP_USER`, `SMTP_PASSWORD` and `MAIL_FROM` (`PadVinder <noreply@padvinder.net>`, see "Mail"), and on staging only `MAIL_SUBJECT_PREFIX=[STAGING]`. `LOGIN_RATE_LIMITS` is never in it: the API's default is on, and it refuses `off` on an HTTPS origin. Do not edit the file on the server: the next provisioning run overwrites it.

## The scripts

All three read their settings from environment variables with the same names as the GitHub secrets. Errors name missing variables, never their values. Provisioning (plan and apply, not `--inspect`) needs every secret of the env file and stops before it reads or changes anything when one is missing, so it never writes an env file the API refuses. It also refuses an `AUTH_SECRET` shorter than 32 characters, and a value of `AUTH_SECRET`, `SMTP_USER`, `SMTP_PASSWORD` or a `BACKUP_` setting with a space, a quote, a backtick, a backslash, `#` or a character outside printable ASCII: the env file holds them unquoted, and Node's `--env-file` would cut or change such a value. Every line they print goes through `redactForLog()`: secrets show as `***`, IP addresses as `<ip>` and the account name as `<account>`.

| Command                                                                                                        | Needs                                                                                                                                                                                   | What it does                                                                                                                                                   |
| -------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pnpm infra:provision --environment <env>`                                                                     | `ALWAYSDATA_ACCOUNT`, `ALWAYSDATA_API_KEY`, `DATABASE_PASSWORD`, `AUTH_SECRET`, `SMTP_USER`, `SMTP_PASSWORD`, `SENTRY_DSN`, `SENTRY_BROWSER_DSN`, the six `BACKUP_` settings, SSH below | Prints the plan: which resources it would create or update. Changes nothing                                                                                    |
| `pnpm infra:provision --environment <env> --apply [--rotate-password]`                                         | same                                                                                                                                                                                    | Reads the env file over SSH, carries out the plan, then writes the env file and creates `releases/`. Never restarts anything; it says when a restart is needed |
| `pnpm infra:provision --environment <env> --inspect`                                                           | `ALWAYSDATA_ACCOUNT`, `ALWAYSDATA_API_KEY`                                                                                                                                              | Read-only. Prints field names and value types of the account's resources, and the managed values of ours, to confirm the names in `src/resources.ts`           |
| `pnpm infra:deploy --environment <env> --tarball padvinder-release.tar.gz --commit <full sha> [--skip-backup]` | `ALWAYSDATA_ACCOUNT`, `ALWAYSDATA_API_KEY`, SSH below                                                                                                                                   | Deploys one release (steps below). `--skip-backup`: production without its backup, for an emergency                                                            |
| `pnpm infra:services --environment <env> (--enable \| --disable \| --restart)`                                 | `ALWAYSDATA_ACCOUNT`, `ALWAYSDATA_API_KEY`                                                                                                                                              | Turns the two services of an environment on or off, or restarts them                                                                                           |
| `pnpm test:fake-host`                                                                                          | Docker, a release tarball for the deploy test                                                                                                                                           | Tests SSH, upload and deploy against a fake host container. In CI as the job `deploy-test`                                                                     |

SSH needs `SSH_KNOWN_HOSTS_FILE` (path to a known_hosts file) and the private key, from one of two places:

- `DEPLOY_SSH_AGENT_SOCK`: the socket of an ssh-agent that holds the key. This is how CI does it: the composite action `.github/actions/alwaysdata-credentials` starts a dedicated agent (without the secrets in its environment), loads the `DEPLOY_SSH_KEY` secret into it over stdin, and writes the `SSH_KNOWN_HOSTS` secret to a file. The key never touches the runner's disk. The action exports `DEPLOY_SSH_AGENT_SOCK` and `DEPLOY_SSH_AGENT_PID`, not `SSH_AUTH_SOCK`, and the final step of each job stops the agent (`ssh-agent -k`).
- `DEPLOY_SSH_KEY_FILE`: path to the private key file, for local runs. When it is set, it wins over `DEPLOY_SSH_AGENT_SOCK`.

The scripts never read `SSH_AUTH_SOCK`, so a local run does not use your personal agent unless you say so.

ssh offers only that key file, or only the keys of that agent (`IdentityAgent=<socket>` with `IdentityFile=none`), never the default keys in `~/.ssh`, and reads no `~/.ssh/config`. With an agent it offers every key the agent holds: the one in CI holds only the deploy key, but a personal agent may hold many, and a server stops after a few wrong ones.

With `--apply`, provisioning first reads the env file over SSH and compares its password, and only then changes anything through the API: a failing SSH login or a password that differs without `--rotate-password` stops the run with nothing changed. This holds on the first run too, when there is no env file yet: the main SSH user exists from the start, so the deploy key only has to be on it before the first apply.

Provisioning is idempotent: a second run plans `ok` for everything and writes nothing through the API. It never deletes a resource and never recreates a database. Provisioning finds a site by its first address, not by name: the API does not keep the name sent on create. A database user gets `FULL` on its own database and `NONE` on every other database the API lists, so the staging user cannot reach production's database. A field that can only be set at creation (database locale, extensions) and differs is reported as a `conflict`; nothing is changed then, and a human resolves it in the panel.

### What a deploy does

1. Checks that the tarball's `release.env` names the given commit, finds both services by their annotation, and reads where `current` points.
2. Uploads the release with rsync over SSH into a new `releases/<name>`, hard-linking unchanged files from the previous release.
3. **Production only:** backs up the database from the new release, on the server: `worker/dist/backup.js --reason deploy` with the env file's settings (`timeout 900`, 15 minutes at most; the error says so when it was stopped). If the backup fails, or the env file lacks a backup setting, the new directory is removed and nothing else changes, as with a failed migration. Staging logs `Backup: skipped` and goes on. `pnpm infra:deploy --skip-backup` skips it for an emergency, such as Backblaze being down; the Deploy workflow never does.
4. Runs the migrations on the server from the new release, with the env file's `DATABASE_URL`. They may take 10 minutes at most (`timeout 600`); the error says so when they were stopped. If they fail, the new directory is removed and nothing else changes.
5. Switches `current` to the new release.
6. Reads the services again, turns disabled ones on, and restarts the API and then the worker through the Alwaysdata API. Every API request gives up after 30 seconds.
7. Polls `https://<address>/api/health` for up to 3 minutes until it answers HTTP 200 with the new commit, `status: ok` and a worker heartbeat from after the restart.
8. If the restart or the health check fails, it switches `current` back, reads the services again and turns on any that Alwaysdata switched off (it does that after repeated quick failures), restarts again and waits for the previous commit's health. The run fails either way, and the error says whether the rollback worked. Migrations are not undone: the old release runs against the migrated database, which is why migrations are additive first (two-step rule in `AGENTS.md`, "API and versioning").
9. Removes old releases.

A deploy with a rollback takes about 7 minutes plus the time of the migrations (at most 10) and of the backup on production (at most 15); the deploy jobs time out after 35, which leaves room for a full rollback.

## GitHub workflows

| Workflow (file)                           | Trigger                                                                                     | What it does                                                                                          |
| ----------------------------------------- | ------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| Deploy (`deploy.yml`)                     | Push to `main`, unless it changes only docs and tests (`paths-ignore`); by hand from `main` | Builds the release once (`release / build`), deploys it to staging, then to production after approval |
| Provision (`provision.yml`)               | By hand from `main` (inputs `environment`, `apply`, `rotate-password`, `inspect`)           | Plans, or applies with `apply`; with `inspect` also prints the account's field names                  |
| Staging services (`staging-services.yml`) | By hand (input `state`: `on` or `off`)                                                      | Turns the staging services on or off                                                                  |
| CI, job `deploy-test` (`ci.yml`)          | Pull requests that touch the deploy path (`scripts/lib/ci-jobs.ts`); skipped otherwise      | `pnpm test:fake-host` with CI's release tarball, and the credentials action with a throwaway key      |

Only `main` reaches the environments: both GitHub environments allow the branch `main` only, and the workflows run there only (a Deploy run by hand from another branch skips its deploy jobs). `workflow_dispatch` ("Run workflow") works only once a workflow file is on `main`.

The jobs that use secrets enter the GitHub environment `staging` or `production` and see only that environment's secrets. The release build has no environment and no secrets. Secrets go into steps through `env:` only, never into a script through `${{ }}`, and the ssh-agent that holds the deploy key is stopped at the end of every job.

The staging deploy, Provision and Staging services of one environment share the concurrency group `deploy-<env>`, so they never run at the same time. See "Operating notes" for the catch.

## Accounts

| Account                            | Who                              | Used for                                                                                            |
| ---------------------------------- | -------------------------------- | --------------------------------------------------------------------------------------------------- |
| Alwaysdata profile                 | The maintainer, 2FA on           | The panel, and the API tokens (a token has the profile's rights)                                    |
| Alwaysdata account `<account>`     | (under that profile)             | Sites, services, databases of both environments; its main SSH user for provisioning and deploys     |
| GitHub organization and repository | The maintainer                   | Workflows, the environments `staging` and `production`, their secrets, approving production deploys |
| Mailbox `noreply@padvinder.net`    | (on the account `<account>`)     | The sender of the login codes, for both environments (see "Mail")                                   |
| DNS of `padvinder.net`             | The maintainer, at the registrar | The DNS records below (not hosted at Alwaysdata)                                                    |

## GitHub setup (once, by hand)

Settings, Environments in the repository. The step by step for the environments, with `gh` commands, is in `docs/repository-settings.md`, section 4. In short:

- [ ] Environment `staging`. Deployment branches and tags: Selected branches and tags, the branch rule `main` only.
- [ ] Environment `production`. Required reviewers: the maintainer. "Prevent self-review" off (one maintainer would block himself). Deployment branches and tags: `main` only.
- [ ] In each environment, these eighteen secrets:

| Name                          | Kind   | Staging and production                             | How to make it                                                                                         |
| ----------------------------- | ------ | -------------------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| `ALWAYSDATA_API_KEY`          | Secret | One token per environment (advised), or one shared | Alwaysdata panel, Profile, Tokens. Needs 2FA on the profile. See below                                 |
| `DEPLOY_SSH_KEY`              | Secret | The same key in both                               | `ssh-keygen`, see below. The private key, the whole file, no passphrase                                |
| `DATABASE_PASSWORD`           | Secret | Different per environment                          | `openssl rand -hex 32`                                                                                 |
| `ALWAYSDATA_ACCOUNT`          | Secret | The same in both                                   | The account name                                                                                       |
| `SSH_KNOWN_HOSTS`             | Secret | The same in both                                   | `ssh-keyscan`, see below                                                                               |
| `AUTH_SECRET`                 | Secret | Different per environment                          | `openssl rand -hex 32`. Better Auth signs sessions with it                                             |
| `SMTP_USER`                   | Secret | The same in both                                   | The mailbox address, `noreply@padvinder.net` (see "Mail")                                              |
| `SMTP_PASSWORD`               | Secret | The same in both                                   | The mailbox's password, `openssl rand -hex 32` (see "Mail")                                            |
| `SENTRY_DSN`                  | Secret | Per environment; the same value in both is fine    | The server project's DSN: Sentry, Settings, Projects, `padvinder-server`, Client Keys (see "Sentry")   |
| `SENTRY_BROWSER_DSN`          | Secret | Per environment; the same value in both is fine    | The browser project's DSN: Sentry, Settings, Projects, `padvinder-browser`, Client Keys (see "Sentry") |
| `BACKUP_S3_ENDPOINT`          | Secret | The same in both                                   | The bucket's S3 endpoint, `https://s3.<region>.backblazeb2.com` (Backblaze: Buckets)                   |
| `BACKUP_S3_REGION`            | Secret | The same in both                                   | The part of the endpoint between `s3.` and `.backblazeb2.com`                                          |
| `BACKUP_S3_BUCKET`            | Secret | The same in both                                   | The bucket's name (see "Making each value")                                                            |
| `BACKUP_S3_ACCESS_KEY_ID`     | Secret | Different per environment                          | The key ID of that environment's server key, limited to the prefix `production/` or `staging/`         |
| `BACKUP_S3_SECRET_ACCESS_KEY` | Secret | Different per environment                          | The application key of that server key, shown once by Backblaze                                        |
| `BACKUP_AGE_RECIPIENT`        | Secret | The same in both                                   | The `age1...` line from `age-keygen` (public; the private key is never on a server)                    |
| `SENTRY_AUTH_TOKEN`           | Secret | The same in both                                   | An organization auth token, for uploading source maps (see "Sentry")                                   |
| `SENTRY_ORG`                  | Secret | The same in both                                   | The slug of the Sentry organization, for uploading source maps (see "Sentry")                          |

**Why `main` only, also for staging.** Both environments live on one Alwaysdata account, and there every SSH user and every API token reaches everything: the staging token can read and change production, and the deploy key logs in as the account's main user, which runs and owns both. Whoever can run code in the `staging` environment can therefore read production's secrets and data. So the account is the security boundary, not the environment, and staging is treated as production-sensitive: only reviewed code on `main` may hold the deploy credentials. A branch cannot be tried on staging from GitHub; merge it, or the maintainer deploys it locally with the CLI (see "Running locally").

The account name, the known-hosts line and the Sentry organization's slug are secrets too, not variables: GitHub prints the `env:` values of a non-secret in a step's log, and this repository's logs are public. A secret is masked there. The known-hosts line holds `ssh-<account>.alwaysdata.net`, so it would reveal the account name. The scripts also mask the account name in their own output.

### Making each value

Run these on your own machine, not on a shared one, and in a temporary directory outside the repository: `cd "$(mktemp -d)"` first. The private key and the known-hosts file would otherwise sit in the repository as untracked files that are easy to commit by accident. Delete the directory when you are done (`rm -r` it), and keep the private key in a password manager if you want to keep it. `gh secret set` reads the value from stdin or prompt for it, so it never lands in your shell history.

**API token.** In the Alwaysdata panel: Profile, then Tokens. Creating a token needs two-factor authentication on the profile. Give it a name per environment (`padvinder-staging`, `padvinder-production`). Leave "allowed IPs" empty: GitHub's runners have changing addresses. The key is shown once:

```sh
gh secret set ALWAYSDATA_API_KEY --env staging --repo PadVinder-net/PadVinder      # paste at the prompt
gh secret set ALWAYSDATA_API_KEY --env production --repo PadVinder-net/PadVinder
```

**Deploy key.** One key pair for the account's main SSH user `<account>`; both environments log in as that user, so the same private key serves both.

```sh
ssh-keygen -t ed25519 -N "" -C padvinder-deploy -f padvinder-deploy
gh secret set DEPLOY_SSH_KEY --env staging --repo PadVinder-net/PadVinder < padvinder-deploy
gh secret set DEPLOY_SSH_KEY --env production --repo PadVinder-net/PadVinder < padvinder-deploy
```

The public key `padvinder-deploy.pub` goes into the Alwaysdata panel (Remote access, SSH, the user `<account>`, keys), before the first apply. That user exists since the account was made; provisioning creates no SSH user. The API has no field for SSH keys, so this is a manual step. Then delete `padvinder-deploy`, or keep it in a password manager. For running the scripts locally, you can make your own key pair the same way and add its public key to the same user.

**Database passwords.** A different one per environment, sent straight to GitHub:

```sh
openssl rand -hex 32 | gh secret set DATABASE_PASSWORD --env staging --repo PadVinder-net/PadVinder
openssl rand -hex 32 | gh secret set DATABASE_PASSWORD --env production --repo PadVinder-net/PadVinder
```

GitHub cannot show a secret again. The password also stands in the env file on the server, and a lost one is replaced by rotating it (below).

**Login secret.** A different one per environment, like the database passwords:

```sh
openssl rand -hex 32 | gh secret set AUTH_SECRET --env staging --repo PadVinder-net/PadVinder
openssl rand -hex 32 | gh secret set AUTH_SECRET --env production --repo PadVinder-net/PadVinder
```

**Mailbox.** Make the password first, then the mailbox with it (see "Mail"), then the secrets. Both environments send from the same mailbox:

```sh
openssl rand -hex 32 > smtp-password      # in the temporary directory; paste it into the panel
gh secret set SMTP_PASSWORD --env staging --repo PadVinder-net/PadVinder < smtp-password
gh secret set SMTP_PASSWORD --env production --repo PadVinder-net/PadVinder < smtp-password
printf noreply@padvinder.net | gh secret set SMTP_USER --env staging --repo PadVinder-net/PadVinder
printf noreply@padvinder.net | gh secret set SMTP_USER --env production --repo PadVinder-net/PadVinder
```

The mailbox address is no real secret (it is the sender of every mail), but another mail service would give a login that is one, so it is a secret from the start.

**Backup bucket and keys.** In Backblaze B2 (an account on the project's administration address, two-factor login on): a private bucket in the EU region with Object Lock on at creation, default retention 35 days in compliance mode, and a lifecycle rule that hides files after 35 days and deletes them 1 day after hiding. Accept the EEA data processing agreement. Then three application keys, each limited to the bucket: a server key per environment (prefix `production/` or `staging/`, `writeFiles` only) and a read key (`listFiles`, `readFiles`) for restores. If a key's upload or list is refused, add `listAllBucketNames`; never give a key `deleteFiles`, `writeFileRetentions` or `bypassGovernance`. Backblaze shows each application key once:

```sh
gh secret set BACKUP_S3_ENDPOINT --env staging --repo PadVinder-net/PadVinder      # paste at the prompt
gh secret set BACKUP_S3_ENDPOINT --env production --repo PadVinder-net/PadVinder
gh secret set BACKUP_S3_REGION --env staging --repo PadVinder-net/PadVinder
gh secret set BACKUP_S3_REGION --env production --repo PadVinder-net/PadVinder
gh secret set BACKUP_S3_BUCKET --env staging --repo PadVinder-net/PadVinder
gh secret set BACKUP_S3_BUCKET --env production --repo PadVinder-net/PadVinder
gh secret set BACKUP_S3_ACCESS_KEY_ID --env staging --repo PadVinder-net/PadVinder      # the staging/ server key
gh secret set BACKUP_S3_SECRET_ACCESS_KEY --env staging --repo PadVinder-net/PadVinder
gh secret set BACKUP_S3_ACCESS_KEY_ID --env production --repo PadVinder-net/PadVinder   # the production/ server key
gh secret set BACKUP_S3_SECRET_ACCESS_KEY --env production --repo PadVinder-net/PadVinder
```

Provisioning refuses an endpoint that is not an `https` address without a path.

**Backup key pair.** On your own machine, in the temporary directory:

```sh
age-keygen -o padvinder-backup.key   # X25519, the default; not -pq
```

The `age1...` line it prints (also the comment `# public key:` in the file) is `BACKUP_AGE_RECIPIENT`, the same in both environments; provisioning refuses anything else. The file is the private key: put it in the password manager, give a paper copy to the second administrator, and add it as `BACKUP_AGE_IDENTITY` to the backup test's environment when that exists. Then delete the file. Without it no backup can be opened.

```sh
gh secret set BACKUP_AGE_RECIPIENT --env staging --repo PadVinder-net/PadVinder      # paste the age1... line
gh secret set BACKUP_AGE_RECIPIENT --env production --repo PadVinder-net/PadVinder
```

**Account and known hosts.**

```sh
gh secret set ALWAYSDATA_ACCOUNT --env staging --repo PadVinder-net/PadVinder      # paste the account name at the prompt
gh secret set ALWAYSDATA_ACCOUNT --env production --repo PadVinder-net/PadVinder

ssh-keyscan -t ed25519 ssh-<account>.alwaysdata.net > known_hosts
ssh-keygen -lf known_hosts   # compare this fingerprint with the one the Alwaysdata panel shows
gh secret set SSH_KNOWN_HOSTS --env staging --repo PadVinder-net/PadVinder < known_hosts
gh secret set SSH_KNOWN_HOSTS --env production --repo PadVinder-net/PadVinder < known_hosts
```

Only store the known hosts after the fingerprint matches; with a wrong one the deploys trust the wrong server.

## Mail

The API sends the login codes and the mails about requests over SMTP, and the worker the queued mails (see "What runs where"). On Alwaysdata it uses Alwaysdata's own SMTP server, logged in as a mailbox on the account: no extra service and no extra cost (decided in `docs/superpowers/specs/2026-11-21-accounts-and-access-design.md`, "Mail in production and staging"). Alwaysdata documents no sending limits and no delivery logs, so delivery is a check (see "Verification"); if mail lands in spam or does not arrive, move to a transactional mail service.

| Setting               | Value                                         | Where it comes from                                                                                                                                                                                                         |
| --------------------- | --------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `SMTP_HOST`           | `smtp-<account>.alwaysdata.net`               | `smtpHost()` in `src/environments.ts`, from the account name                                                                                                                                                                |
| `SMTP_PORT`           | `465`, TLS from the first byte                | `smtpPort` in `src/environments.ts`. The only port Alwaysdata's login details page lists                                                                                                                                    |
| `SMTP_USER`           | `noreply@padvinder.net`                       | Secret `SMTP_USER`. Alwaysdata's SMTP login is the full mailbox address                                                                                                                                                     |
| `SMTP_PASSWORD`       | The mailbox's password                        | Secret `SMTP_PASSWORD`                                                                                                                                                                                                      |
| `MAIL_FROM`           | `PadVinder <noreply@padvinder.net>`           | `mailFrom` in `src/environments.ts`. Must be the mailbox `SMTP_USER` logs in as                                                                                                                                             |
| `MAIL_SUBJECT_PREFIX` | `[STAGING]` on staging, not set on production | `mailSubjectPrefix` in `src/environments.ts`. The mailer (`packages/mail`) puts it and a space before the subject of every mail, from the API and from the worker, so a mail from staging cannot be mistaken for a real one |

**The mailbox name is fixed by `mailFrom`:** the mailbox must be `noreply@padvinder.net`, and `SMTP_USER` must be that address. Alwaysdata's SMTP server sends as the mailbox it logs in as, so while the SMTP host is Alwaysdata's, provisioning refuses an `SMTP_USER` that differs from the address in `mailFrom` (the error names the variable, not the values). Another mailbox name means changing `mailFrom` in a pull request first.

The API requires TLS whenever it logs in (port 465: TLS at once; any other port: STARTTLS or nothing is sent), so the password never travels in plain text. Staging and production send from the same mailbox, with the same sender; a code only works in the environment that sent it.

**Make the mailbox, once, before the first Provision with login.** In the panel:

1. Domains: check that `padvinder.net` is listed (the sites use it, so it probably is). If it is not, add it as a domain whose DNS stays elsewhere: do not move the name servers to Alwaysdata; DNS stays at the registrar (see "DNS").
2. Emails, Addresses, Add: domain `padvinder.net`, local part `noreply`, password the one made for `SMTP_PASSWORD` (see "Mailbox" under "Making each value"). Leave the other settings at their defaults; set a small quota if you like, nothing needs to stay in it.
3. Domains, `padvinder.net`, DNS records: this lists the SPF, DKIM and DMARC records Alwaysdata wants. Copy them to the registrar (see "DNS"). Mail sent before they are in place is likely to land in spam.

**Moving to another mail service** (Lettermint, Brevo): the API and the worker only assume SMTP. Change `smtpHost()`, `smtpPort` and, if the sender changes, `mailFrom` in `src/environments.ts` (a pull request), set `SMTP_USER` and `SMTP_PASSWORD` to the service's SMTP login, put the service's SPF and DKIM records at the registrar, then run Provision with `apply` and restart the services.

## First run, in this order

The workflows reach the environments only from `main`, so the first runs happen after pull request 8 is merged.

1. **Secrets** in both environments, as above, and the mailbox (see "Mail").
2. **Add the deploy public key** `padvinder-deploy.pub` to the main SSH user `<account>` in the panel (see "Deploy key"). That user came with the account; no SSH user is created.
3. **Merge pull request 8.** Its Deploy run fails safely, because nothing is provisioned yet: the staging job loads the key, unpacks the release and asks the API for the services, then stops with `Deploy failed: Found no service "padvinder-api (staging)". Found no service "padvinder-worker (staging)". Run pnpm infra:provision --environment staging to see what differs.` It has not used SSH or changed anything, and production does not start, because it needs the staging job.
4. **Plan staging, read-only.** Actions, Provision, Run workflow (from `main`), environment `staging`, `apply` off, `inspect` on. Nothing changes, and SSH is not used. Check the plan, and compare the inspect output with the `UNVERIFIED` fields in `src/resources.ts`. If the names differ, fix them there in a pull request, merge it (its Deploy run fails as in step 3) and plan again.
5. **Apply staging.** The same with `apply` on. It first reads `padvinder/staging/.env` over SSH (there is none yet); if the key from step 2 is missing, it stops there with nothing changed and says so. Then it creates the database, the database user, the site and the two services, writes `padvinder/staging/.env` and creates `releases/`.
6. **Deploy to staging.** Actions, Deploy, Run workflow (from `main`); or re-run the failed run of step 3. The services start failing as soon as they are created (no release yet), and Alwaysdata may turn them off; the first deploy turns them on. The production job then waits for approval: reject it for now (Review deployments): production is not provisioned yet, and a deploy waiting in the group `deploy-production` gets in the way of provisioning it (see "Operating notes").
7. **Verify** staging: the "Verification" section below.
8. **Production:** steps 4 and 5 with `production`. Each run waits for your approval, also a plan. The key is already on the main SSH user. Then run Deploy again from `main`, check staging, and approve the production job.

## Sentry

The design is `docs/superpowers/specs/2026-11-26-logging-and-monitoring-design.md`. The API and the worker report errors and traces to the Sentry project `padvinder-server`; the app and the portal report through the API's tunnel to `padvinder-browser`, and so do the problem reports (an organization in the EU region, free Developer plan). The maintainer sets up the organization by hand, once; it is not scripted. The repository is public: never write the organization's slug, the DSN or a token in a file, an issue or a pull request.

Done by the maintainer on 26 and 27 November 2026, including the uptime monitor and the alert rules.

- [x] Make the organization **in the EU region** (Frankfurt; it cannot be changed later) and two projects: `padvinder-server` for the API and the worker, and `padvinder-browser` for the app and the portal. Why two: inbound filters only for the browser, alert rules per side, and a separate rate limit for the public tunnel, so a flood of browser errors cannot crowd out a server outage. The API and the worker share a project; the tag `service` tells them apart.
- [x] Security & Privacy: do not store IP addresses; the default scrubbers on; an Advanced Data Scrubbing rule that removes email addresses from all fields, if the free plan has it.
- [x] Show Generative AI Features off (and no Seer).
- [x] Inbound filters on: browser extensions, legacy browsers and web crawlers on `padvinder-browser`; localhost on both projects.
- [x] Spike protection on, with its notification, on both projects.
- [x] A rate limit on the DSN key (Client Keys) of `padvinder-browser`, for example 300 events an hour, if the free plan has it; on `padvinder-server` a higher one or none.
- [x] Alert rules that mail the member, for the environment `production` only, on each project. On `padvinder-server`: a new issue, a resolved issue that comes back, an issue that escalates, and the uptime monitor's issue. On `padvinder-browser`: the same three, and every new problem report (user feedback). Staging records issues but mails nobody.
- [x] The uptime monitor on `padvinder-server`, on `https://padvinder.net/api/health`, every minute. An outage mails within about four minutes.
- [x] The weekly report mail on.
- [x] The GitHub integration on both projects (links from stack traces to the code, suspect commits), if the free plan has it.
- [x] An organization auth token, for `SENTRY_AUTH_TOKEN`.

How it works on the server:

- **Off without a DSN.** The API and the worker read `SENTRY_DSN` and `PADVINDER_ENVIRONMENT` from the env file; the API also reads `SENTRY_BROWSER_DSN`, which the tunnel and the problem reports use (the worker checks it at start-up through `readMonitoringSettings` but does not use it). Without `SENTRY_DSN` Sentry is off on the server (locally, in tests, in CI, in the container smoke test); without `SENTRY_BROWSER_DSN` the tunnel answers 204 and drops the envelope, and a problem report is only logged and answers 204. An invalid `SENTRY_DSN` or `SENTRY_BROWSER_DSN` (not a DSN: an `http` or `https` address with a public key and a numeric project ID, `parseDsn` in `packages/monitoring`) or `PADVINDER_ENVIRONMENT` (not `production`, `staging` or `development`) stops the service at once with only that message, before the rest of the environment is checked; the message never holds the value.
- **Provisioning requires both DSNs** like every other secret of the env file, and requires an `https` DSN by the same rule: it stops before it changes anything when `SENTRY_DSN` or `SENTRY_BROWSER_DSN` is missing. **Set `SENTRY_BROWSER_DSN` in both GitHub environments before the next Provision run, or Provision stops** (see "Rolling out Sentry").
- **Source maps.** `pnpm release:build` injects Sentry debug IDs into the server and browser bundles and moves their maps to `release/sourcemaps/`; the servers never use them. The Deploy workflow uploads that directory before it switches releases: `api` and `worker` to `padvinder-server`, `mobile` and `portal` to `padvinder-browser` (`scripts/upload-sourcemaps.sh`, with the secrets `SENTRY_AUTH_TOKEN` and `SENTRY_ORG`; the slug reaches sentry-cli through its environment only, never on a command line). The upload has a 5-minute limit and `continue-on-error`: a failed upload never fails a deploy, it only leaves the next errors without readable stack traces. Without `SENTRY_AUTH_TOKEN` (a local deploy) it uploads nothing. The EU region's address, `https://de.sentry.io`, is the default of `SENTRY_URL`.
- **The sentry-cli image.** `scripts/sentry-cli.sh` runs `getsentry/sentry-cli` in Docker, pinned by tag and digest. The release build pulls it from Docker Hub, so a registry outage fails the release build (try again later). The upload mounts the checkout read-only, because the deploy uses that checkout afterwards with the deploy credentials.
- **Test error.** A platform admin can make the API throw on purpose: `POST /api/system/test-error` answers 500 and the error arrives in Sentry with the trace of its database query.

## Rolling out Sentry

The maintainer, once, in this order:

1. If you already made the project `padvinder`: rename its slug to `padvinder-server` (Settings, Projects, padvinder, General). Its DSN stays the same (a DSN names the project by its number, not its slug) and is `SENTRY_DSN`. Raise or remove its key's rate limit if you set the browser's 300 an hour on it, and remove browser-only inbound filters if you like. Then make `padvinder-browser` and set `SENTRY_BROWSER_DSN`.
2. Make the organization (if it does not exist), the projects `padvinder-server` and `padvinder-browser` and an organization auth token, and do the checklist in "Sentry".
3. Set the secrets `SENTRY_DSN` (the server project's), `SENTRY_BROWSER_DSN` (the browser project's), `SENTRY_AUTH_TOKEN` and `SENTRY_ORG` in both GitHub environments. Do this before the next Provision run: Provision refuses to run until both DSNs are set in that environment.
4. Merge. Then run Provision with `apply` for staging and for production (it writes `SENTRY_DSN`, `SENTRY_BROWSER_DSN` and `PADVINDER_ENVIRONMENT`), and restart the services (`pnpm infra:services --environment <env> --restart`) or deploy again.

A deploy before step 4 works: without `SENTRY_DSN` the API and the worker run with Sentry off, and without `SENTRY_BROWSER_DSN` the tunnel and the problem reports drop what they get. The sections of "Verification" below say what to check afterwards.

## Rolling out login

The login pull request makes the API refuse to start without `PUBLIC_ORIGIN`, `AUTH_SECRET`, `SMTP_HOST`, `SMTP_PORT` and `MAIL_FROM`, which only that pull request's provisioning code writes to the env file. The worker did not need them then; since pull request 3a of the portal administration (adding people) it refuses to start without `PUBLIC_ORIGIN`, `SMTP_HOST`, `SMTP_PORT` and `MAIL_FROM` too. Both env files hold them since login was rolled out, so that pull request needs no provisioning: a deploy to an environment whose file lacks them fails its health check (no heartbeat) and switches back. The Provision workflow runs from `main` only, so there are two orders. The first one keeps every deploy green; the second one is the fallback.

Both start the same:

1. **Secrets:** `AUTH_SECRET`, `SMTP_USER` and `SMTP_PASSWORD` in both environments (see "Making each value"). Until they are set, Provision stops with `Set these environment variables: AUTH_SECRET, SMTP_USER, SMTP_PASSWORD` and changes nothing.
2. **Mailbox** `noreply@padvinder.net` on the account, with the password of `SMTP_PASSWORD` (see "Mail").
3. **DNS:** the SPF, DKIM and DMARC records at the registrar (see "DNS"). They may take a while; login works without them, but mail is likely to land in spam until they are in place.

**Safer order: provision from the branch before merging.**

4. On your machine, check out the login pull request's branch and run `pnpm infra:provision --environment staging --apply` with the settings of "Running locally" (including `AUTH_SECRET`, `SMTP_USER` and `SMTP_PASSWORD`, the same values as the GitHub secrets). The plan is `ok` for every resource; it rewrites `padvinder/staging/.env` with the login lines. Do not restart: the running API ignores variables it does not know, so it keeps working on the new file. Do the same for `production` if you want to approve production right after the merge.
5. **Merge.** Do not run the Provision workflow from `main` between step 4 and the merge: `main`'s code would write the env file without the login lines again.
6. The Deploy run of the merge now passes on staging. When its production job asks for approval, approve it if step 4 covered production; otherwise reject it, provision production (Provision workflow, `apply` on) and run Deploy from `main` again.
7. **Check staging:** log in on `https://staging.padvinder.net/app/` with an address of your own, and work through the login rows in "Verification".

**Fallback: if the merge's Deploy ran before provisioning.**

4. **Merge** without step 4 above. Its Deploy run fails safely on staging, unless you cancel it while it is still at `release / build`. What you see: the migrations run (they only add tables, so the old release keeps working on them), `current` switches, the services restart, and the new API exits at once with `Invalid API environment: AUTH_SECRET: ...; PUBLIC_ORIGIN: ...; SMTP_HOST: ...; SMTP_PORT: ...; MAIL_FROM: ...` in its service log (`admin/logs/services/`). The health check gives up after 3 minutes, the deploy switches back to the previous release, restarts, and fails with `Deploy of <commit> failed its health check and was rolled back to <previous release>. ... The rollback to <commit> passed its health check.` Staging keeps running the old release. The production job does not start, because it needs the staging job.
5. **Provision staging:** Actions, Provision, environment `staging`, `apply` on. The plan is `ok` for every resource; it rewrites `padvinder/staging/.env` with the login lines and says the services must be restarted. No restart needed now: the next step restarts them.
6. **Deploy to staging:** re-run the failed Deploy run (Re-run failed jobs), or run Deploy from `main`. When its production job asks for approval, reject it for now (a deploy waiting in `deploy-production` gets in the way of provisioning production, see "Operating notes").
7. **Check staging:** as in step 7 above.
8. **Production:** Provision `production` with `apply` on (it waits for your approval), then run Deploy from `main` again, and approve its production job.

If production has not been provisioned at all yet, provisioning it is its first run ("First run", step 8); the secrets of step 1 are then already in place.

## Running locally

The same commands work on your machine with the settings in the environment variables. Keep the key and the known-hosts file outside the repository. Do not pass secrets as arguments, and do not put them in `.env` files in the repository. For example, in bash or zsh:

```sh
export ALWAYSDATA_ACCOUNT='<account>'
read -rs ALWAYSDATA_API_KEY && export ALWAYSDATA_API_KEY        # paste, Enter
read -rs DATABASE_PASSWORD && export DATABASE_PASSWORD          # only for provisioning
read -rs AUTH_SECRET && export AUTH_SECRET                      # only for provisioning
read -rs SMTP_USER && export SMTP_USER                          # only for provisioning
read -rs SMTP_PASSWORD && export SMTP_PASSWORD                  # only for provisioning
export DEPLOY_SSH_KEY_FILE="$HOME/.ssh/padvinder-deploy" SSH_KNOWN_HOSTS_FILE="$HOME/.ssh/padvinder-known-hosts"   # outside the repository
pnpm infra:provision --environment staging
```

To try the agent path as CI takes it, start a dedicated agent with only the deploy key for this shell and point `DEPLOY_SSH_AGENT_SOCK` at it:

```sh
unset DEPLOY_SSH_KEY_FILE
eval "$(ssh-agent -s)" && ssh-add -t 1h "$HOME/.ssh/padvinder-deploy"   # or pipe the key in: ssh-add -t 1h -
export DEPLOY_SSH_AGENT_SOCK="$SSH_AUTH_SOCK"
pnpm infra:provision --environment staging
ssh-agent -k                                                          # stop it when done
```

`DEPLOY_SSH_AGENT_SOCK="$SSH_AUTH_SOCK"` with your own agent also works, as a deliberate choice: ssh then offers every key that agent holds, and a server stops after a few wrong ones.

A local deploy needs a release built from a clean tree:

```sh
pnpm release:build
pnpm infra:deploy --environment staging --tarball padvinder-release.tar.gz --commit "$(git rev-parse HEAD)"
```

## Administration tool

The administration tool is `api/dist/admin.js`, which is part of every release. The maintainer makes the first platform admin of an environment with it, and uses it in an emergency, for example when no platform admin can log in. Everything else is done in the portal now, but the tool can still create organizations and working groups and give roles. It needs only `DATABASE_URL`. Run it over SSH from the live release, with the same two env files as the services. `NODEJS_VERSION=24` is needed because the default Node of an SSH session is not guaranteed (the deploy step sets it too):

```sh
ssh <account>@ssh-<account>.alwaysdata.net
cd padvinder/<env>/current
NODEJS_VERSION=24 node --env-file=release.env --env-file=../../.env api/dist/admin.js list
NODEJS_VERSION=24 node --env-file=release.env --env-file=../../.env api/dist/admin.js --help   # all commands
```

`list` prints organizations and working groups with their IDs, and no personal data. `drain-import-error-log --id <drain import id>` prints the log of the run that failed a drain import (the lines the worker logged, without names, addresses or coordinates), or `no error log`; it is how to see why a street fetch failed, besides Sentry. The other commands print an ID or `changed` or `unchanged`; an error is one line on stderr and exit code 1. The grant commands create the account when the address is unknown (and then print `changed (new account for <address>)`), so check the address carefully. Every change is written to the audit log with the system as actor. The first platform admin is made this way: `grant-platform-admin --email <address>`; the person then logs in with that address. After that, platform admins are appointed and removed in the portal, on the page Hoofdbeheerders; `grant-platform-admin` and `revoke-platform-admin` stay for emergencies. Organizations and working groups are made in the portal now; the tool can still make them: `create-organization --name <name> --admin-email <address> [--contact-email <address>]` and `create-working-group --organization <id> --name <name> --city <city> --coordinator-email <address>` print the new ID, and on a second line `new account for <address>` when they made the account. The tool refuses to revoke the last admin of an organization or the last coordinator of an active working group, and `list` marks an organization without an admin with `[no admin]` and an active working group without a coordinator with `[no coordinator]`. The deploy smoke test runs `list` once, so CI proves the tool is in the artifact. Locally, use `pnpm admin <command>` from the repository root.

**Before deploying the pull request "Organizations, working groups and roles" to an environment**, give every organization there an admin and every active working group a coordinator, with `grant-organization-admin` and `grant-coordinator` (`list` shows the IDs; a grant changes nothing where the person has the role already). After the deploy, `list` marks what is still missing. Nothing breaks while one is missing, but the request mails of a group without a coordinator go only to its organization's admins, and with neither they reach nobody. Check too that no two organizations, and no two working groups of one organization, have names that differ only in capitals: the migrations make names unique ignoring capitals and fail on such a pair, and the deploy then stops with nothing else changed ("What a deploy does", step 4). The tool has no rename, so rename one of the pair with `psql` first.

## Operating notes

- **Merging to `main`** deploys to staging, then waits for your approval for production. Approve in the run (Review deployments).
- **A branch on staging:** only by merging it, or by the maintainer locally with the CLI (`pnpm release:build` on the branch, then `pnpm infra:deploy --environment staging`, see "Running locally"). GitHub never deploys a branch other than `main`: the environments allow `main` only (see "GitHub setup"). After a local deploy of a branch, run Deploy from `main` to put `main` back on staging.
- **A branch's migrations stay on staging.** Deploying a branch locally applies its migrations to the staging database, and Drizzle tracks migrations by name. If such a migration is later changed or dropped before the merge, staging no longer matches `main`'s migrations: the changed one is never run again, and a dropped one's tables stay. When that happens, recreate the staging database (drop it in the panel and run Provision with `apply`, which creates it with the right locale) or restore it from a backup taken before the branch, then deploy `main` again.
- **Approving an older run.** The production job deploys its commit when every newer commit on `main` changes only paths that Deploy ignores (docs, tests, stories, screenshots, end-to-end tests). When a newer commit changes the release, the job deploys nothing and fails red, with an error that names that commit. That commit's own run deploys it, or run Deploy by hand from `main`.
- **Rollback.** A failed health check rolls back on its own. For a manual rollback of production: revert the change on `main` (a pull request), which deploys the reverted state; re-running an older run's production job does not work, because it fails when a newer commit on `main` changes the release. In a hurry, deploy an older commit locally (check it out, `pnpm release:build`, `pnpm infra:deploy`). Re-running an older run's staging job does put that older commit on staging, as long as its artifact exists (30 days).
- **Do not start Provision (either environment) or Staging services while a deploy of that environment is queued.** They share the concurrency group `deploy-<env>` (`deploy-staging` and `deploy-production`), and GitHub cancels a pending run when a newer one joins the group. A running job is never cancelled. If a deploy was cancelled this way, re-run it (Re-run failed jobs).
- **Provisioning never restarts the services.** When the env file changed it prints `The services must be restarted ...`. Restart with `pnpm infra:services --environment <env> --restart` locally, in the panel (Advanced, Services), or by deploying again.
- **Logs** are in `/home/<account>/admin/logs/services/<folder>/<service id>-<date>.log` (service output: API and worker, with Alwaysdata's own lines), `/home/<account>/admin/logs/http/` (requests) and `/home/<account>/admin/logs/sites/` (site starts and errors). The service logs are JSON lines with `service`, `level` and `msg`: one line per request at `info`, and health checks only on a warning. Read them over SSH with `jq -R 'fromjson?'`, which skips Alwaysdata's own lines that are not JSON (`pino-pretty` is not in the release, and nothing is installed on the server), or in the panel. The deploy steps are in the GitHub Actions run.
- **Processes and memory:** the panel, Advanced, Processes. Services run on servers separate from SSH.
- **A database session** on an environment's database: over SSH, with `psql`, given the connection by a few lines of Node that read `DATABASE_URL` from the environment's env file (`--env-file`, as the services do) and start `psql` with `PGHOST`, `PGPORT`, `PGUSER`, `PGPASSWORD` and `PGDATABASE` in its environment. The password is never in an argument (anyone on the shared SSH host can read arguments with `ps`; a process's environment only its own user), never printed and never in the shell history. Do not source the env file in the shell instead: its values are not quoted for a shell (`MAIL_FROM=PadVinder <…>`).

  ```sh
  ssh <account>@ssh-<account>.alwaysdata.net
  cd padvinder/<env>
  NODEJS_VERSION=24 node --env-file=.env -e '
  const url = new URL(process.env.DATABASE_URL);
  const keep = ["PATH", "HOME", "TERM", "LANG", "PAGER"];
  const env = Object.fromEntries(keep.filter((key) => process.env[key]).map((key) => [key, process.env[key]]));
  Object.assign(env, {
    PGHOST: url.hostname,
    PGPORT: url.port || "5432",
    PGUSER: decodeURIComponent(url.username),
    PGPASSWORD: decodeURIComponent(url.password),
    PGDATABASE: decodeURIComponent(url.pathname.slice(1)),
  });
  const { status } = require("node:child_process").spawnSync("psql", [], { stdio: "inherit", env });
  process.exit(status ?? 1);
  '
  ```

  `psql` gets only those variables, not the env file's other secrets. Check the database name in the prompt (`<account>_production` or `<account>_staging`) before you type anything; `\q` ends the session. Use it only for what the application offers no way to do, such as the procedures in [`docs/emergency-procedures.md`](../../docs/emergency-procedures.md). Tried locally against a stand-in env file (26 November 2026); not yet on the account (see "Verification").

- **The last platform admin lost all passkeys:** follow "The last platform admin lost all passkeys" in [`docs/emergency-procedures.md`](../../docs/emergency-procedures.md), in a database session as above. Another platform admin repairs a platform admin in the portal instead.
- **Backups:** Alwaysdata makes a daily dump in `/home/<account>/admin/backup/<date>/postgresql/<database>.sql.zst`. On top of that the worker makes an encrypted dump to Backblaze B2 every night at 03:00 (Europe/Amsterdam), and a production deploy makes one before its migrations ("What a deploy does", step 3). A backup on demand, over SSH, from the current release:

  ```sh
  ssh <account>@ssh-<account>.alwaysdata.net
  cd padvinder/<env>/current
  NODEJS_VERSION=24 node --env-file=release.env --env-file=../../.env worker/dist/backup.js --reason manual
  ```

  It exits 0 on success and 1 on a failure or a missing setting, and prints which settings are missing, never their values. A nightly run that was retried after a restart in between (a deploy at 03:00) may leave one Sentry check-in open, which times out as a false alarm.

- **Mails from staging carry `[STAGING]`.** After the pull request that added `MAIL_SUBJECT_PREFIX` is merged, run Provision for `staging` with `apply` on once (it rewrites the env file with the new line), then restart staging's services (`pnpm infra:services --environment staging --restart`) or wait for the next deploy. Until then staging's mails have no prefix; nothing breaks.

### Rotation schedule

| Secret                                          | Why                                                                                                                           | When                                                                                                                                                                |
| ----------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `ALWAYSDATA_API_KEY`                            | Full rights of the profile over the whole account; the public docs do not say whether tokens expire                           | Every January (before the feature freeze around 1 February, so nothing changes during the season), and at once when a log or a runner may have exposed it           |
| `DEPLOY_SSH_KEY`                                | Full SSH access to the account                                                                                                | Every January, together with the API token                                                                                                                          |
| `DATABASE_PASSWORD` (per environment)           | Readable on the server in `padvinder/<env>/.env` by anything on the account                                                   | Every January; at once when someone with access leaves, or on suspicion                                                                                             |
| `SMTP_PASSWORD` (both environments)             | Sends mail as `noreply@padvinder.net`; readable on the server in both env files                                               | Every January, together with the database passwords; at once when someone with access leaves, or on suspicion                                                       |
| `AUTH_SECRET` (per environment)                 | Signs the sessions and encrypts the stored login codes; readable on the server in the env file                                | Not on a schedule: rotating it logs every user of that environment out, and open login codes stop working. At once when someone with access leaves, or on suspicion |
| `SENTRY_AUTH_TOKEN`                             | Uploads source maps to the Sentry projects; no use for anything else, but it writes to the organization                       | Every January, together with the API token; at once on suspicion                                                                                                    |
| `SENTRY_DSN` (per environment)                  | Lets anyone who has it send events to the server project; readable on the server in the env file                              | Not on a schedule. On suspicion of abuse: make a new client key in Sentry, set the secret, Provision with `apply`, restart, then delete the old key                 |
| `SENTRY_BROWSER_DSN` (per environment)          | Lets anyone who has it send events to the browser project; readable on the server in the env file                             | Not on a schedule; the same steps as `SENTRY_DSN`, with a new client key of `padvinder-browser`                                                                     |
| `BACKUP_S3_SECRET_ACCESS_KEY` (per environment) | Writes to the backup bucket under the environment's prefix; cannot read or delete, but readable on the server in the env file | Every January, together with the others; at once on suspicion (an old object stays locked 35 days whatever happens)                                                 |
| `BACKUP_AGE_RECIPIENT`                          | A public key: no secret by itself, but whoever holds the matching private key reads every backup                              | Not on a schedule. On suspicion of the private key: the `age` steps in "Rotating a secret"                                                                          |
| `ALWAYSDATA_ACCOUNT`, `SSH_KNOWN_HOSTS`         | Not real secrets; secrets only to stay out of public logs                                                                     | Only when the account moves or Alwaysdata changes its host key                                                                                                      |
| `SENTRY_ORG`                                    | Not a real secret; a secret only to stay out of public logs                                                                   | Only when the Sentry organization changes                                                                                                                           |
| `SMTP_USER`                                     | Not a real secret on Alwaysdata (the sender address); a secret for another mail service's login                               | Only when the mailbox or the mail service changes                                                                                                                   |

"At once" also covers a lost or compromised laptop that held a key or token, and anyone losing access.

Secrets that later slices add get a row here when they are added. Example: the VAPID key pair (rotating it invalidates every push subscription, so devices must subscribe again). This is guidance for whoever adds them, not a list of existing rows.

The workflow `rotation-reminder.yml` opens an issue every 1 January with a checklist. How to rotate each secret is in the next section.

### Rotating a secret

- **Database password:** set a new `DATABASE_PASSWORD` in the environment (`openssl rand -hex 32 | gh secret set ...`), then run Provision with `apply` and `rotate-password` on. Without `rotate-password` the run refuses, because the env file would then disagree with the database user. Then restart the services straight away: new database connections fail until they run with the new file.
- **API token:** make a new token in the panel, set `ALWAYSDATA_API_KEY`, delete the old token in the panel.
- **Deploy key:** make a new key pair, add the new public key to the main SSH user `<account>` in the panel, set `DEPLOY_SSH_KEY` in both environments, check that a deploy or a Provision apply works, then remove the old public key in the panel. The key must have no passphrase: the action loads it into ssh-agent without a prompt, and fails with "Could not load DEPLOY_SSH_KEY into ssh-agent" otherwise.
- **SSH host key** (only if Alwaysdata changes it): make `SSH_KNOWN_HOSTS` again, after checking the fingerprint.
- **Mailbox password:** make a new one (`openssl rand -hex 32 > smtp-password` in a temporary directory), set `SMTP_PASSWORD` in both environments, change the password of `noreply@padvinder.net` in the panel (Emails, Addresses), then run Provision with `apply` for staging and for production and restart both environments' services (`pnpm infra:services --environment <env> --restart`). From the change in the panel until the restart no login mail goes out; users press "Stuur opnieuw" after it. Do it at a quiet moment.
- **Sentry:** the auth token: make a new organization auth token in Sentry, set `SENTRY_AUTH_TOKEN` in both environments, then revoke the old one. The DSN: see its row above.
- **Backups, B2 key:** make a new application key for the environment in B2 (the same prefix, `writeFiles` only, limited to the bucket), set `BACKUP_S3_ACCESS_KEY_ID` and `BACKUP_S3_SECRET_ACCESS_KEY` in that environment, run Provision with `apply`, restart the services (`pnpm infra:services --environment <env> --restart`), check the next backup (`worker/dist/backup.js --reason manual`, see "Operating notes"), then delete the old key in B2. The read key of the environment `backup-test` rotates the same way, in B2 and in GitHub.
- **Backups, `age` pair:** the steps are in "Settings and secrets" of [the backup design](../../docs/superpowers/specs/2026-12-05-export-and-backup-design.md) ("Rotation"). Make a new pair with `age-keygen`, put the private key in the vault, on paper and in `backup-test`, set the new `BACKUP_AGE_RECIPIENT` in both environments, Provision with `apply`, restart. Keep the old private key until the last backup encrypted with it has expired: 35 days.
- **Login secret:** `openssl rand -hex 32 | gh secret set AUTH_SECRET --env <env> ...`, Provision with `apply` (no `rotate-password`: that is for the database password only), then restart the services. Every user of that environment is logged out and must ask for a new code.

### Turning staging off and on

Staging shares 1 GB of RAM with production. Actions, Staging services, Run workflow, `off` or `on`; locally `pnpm infra:services --environment staging --disable` or `--enable`. A deploy to staging turns it on again. Staging stays on by default (decided 22 November 2026, after the memory measurement in "Verification").

## DNS

DNS for `padvinder.net` is hosted at the registrar, not at Alwaysdata. These are the records as they are on 26 November 2026, as names and types only. Read the values in the registrar's DNS panel; the addresses they must point at are in the Alwaysdata panel (Advanced, Server status, the HTTP servers; see [external addresses](https://help.alwaysdata.com/en/docs/web-hosting/sites/use-external-addresses/)).

| Name                                  | Type | Purpose                                             |
| ------------------------------------- | ---- | --------------------------------------------------- |
| `padvinder.net`                       | A    | Production, Alwaysdata HTTP server (IPv4)           |
| `padvinder.net`                       | AAAA | Production, Alwaysdata HTTP server (IPv6)           |
| `padvinder.net`                       | TXT  | SPF                                                 |
| `padvinder.net`                       | MX   | Mail for `padvinder.net` (added 25 November 2026)   |
| `_dmarc.padvinder.net`                | TXT  | DMARC (added 25 November 2026)                      |
| `alwaysdata._domainkey.padvinder.net` | TXT  | DKIM, Alwaysdata's key (confirmed 26 November 2026) |
| `padvinder.net`                       | NS   | The registrar's name servers (3)                    |
| `staging.padvinder.net`               | A    | Staging, Alwaysdata HTTP server (IPv4)              |
| `staging.padvinder.net`               | AAAA | Staging, Alwaysdata HTTP server (IPv6)              |
| `www.padvinder.net`                   | A    | Not in any site's addresses yet                     |
| `www.padvinder.net`                   | AAAA | Not in any site's addresses yet                     |

There are no CAA records.

**To do for mail** (see "Mail"; the values come from the Alwaysdata panel, Domains, `padvinder.net`, DNS records, and are not written here):

- [x] SPF: the SPF `TXT` record of `padvinder.net` has Alwaysdata's `include:` mechanism (25 November 2026). It is the only SPF record; keep it that way, because a second one makes SPF fail.
- [x] DKIM: the `TXT` record Alwaysdata shows for `padvinder.net`, at `alwaysdata._domainkey.padvinder.net` (confirmed with `dig` on 26 November 2026; Gmail reported `DKIM: PASS` on 25 November 2026).
- [x] DMARC: `_dmarc.padvinder.net` has a `TXT` record (25 November 2026). "Verification" shows SPF, DKIM and DMARC passing, so a stricter policy is possible when the maintainer decides to.
- [x] MX: `padvinder.net` has MX records (25 November 2026). Without them, bounces and replies to `noreply@padvinder.net` reach nobody; sending works either way.

Record each one in the table above (name and type only) once it exists. `www.padvinder.net` resolves, but no PadVinder site serves it, so it has no certificate. Either add it to the production site (with a redirect) or remove the records; that is a decision for the maintainer.

Let's Encrypt only issues a certificate when the address already points at Alwaysdata, so DNS comes before the site.

**Passkeys belong to the host name.** The relying party ID of the admins' passkeys is the host name of `PUBLIC_ORIGIN` (`padvinder.net`, `staging.padvinder.net`). A passkey works only on that host name, so moving an environment to another domain makes every passkey there useless. After such a move, a platform admin removes each admin's passkeys (Verwijder toegangssleutels) and the admins add new ones; for the platform admins themselves, see "The last platform admin lost all passkeys" in [`docs/emergency-procedures.md`](../../docs/emergency-procedures.md). Moving to another host with the same domain keeps them.

## Rebuilding from scratch

### On a new Alwaysdata account

1. Make the account, its API token, the mailbox (see "Mail") and the GitHub secrets for it (`ALWAYSDATA_ACCOUNT`, `ALWAYSDATA_API_KEY`, `SSH_KNOWN_HOSTS` change, and `SMTP_PASSWORD` if the new mailbox has another password; keep or remake the others; keep `AUTH_SECRET` so nobody is logged out). The DKIM record of the new account replaces the old one at the registrar.
2. Follow "First run" up to and including the apply, for each environment.
3. Restore the database before the first deploy (below). The deploy's migrations then find nothing to do.
4. Copy files: today there are none besides the env file and the releases, which provisioning and the deploy make again. Once photos exist, copy their storage directory too.
5. Deploy, then point DNS at the new account and wait for the certificates.

### On another host

Everything is plain Linux processes against a standard PostgreSQL; nothing here depends on Alwaysdata except the scripts in this directory. A host needs Node.js 24, PostgreSQL 18 with PostGIS 3.6 (port 5432 directly, no pooler in between), and a reverse proxy with TLS that forwards to the API port.

1. **Database.** Create it with the same locale, so sort order and indexes do not change:

   ```sh
   createdb --template=template0 --encoding=UTF8 --locale-provider=builtin --locale=C.UTF-8 padvinder
   psql -d padvinder -c 'CREATE EXTENSION postgis'
   ```

2. **Dump and restore.** From the old server (or from Alwaysdata's daily dump):

   ```sh
   pg_dump --format=custom --no-owner --no-privileges --dbname="$OLD_DATABASE_URL" --file=padvinder.dump
   pg_restore --no-owner --no-privileges --dbname="$NEW_DATABASE_URL" padvinder.dump
   ```

   An error that the `postgis` extension already exists is harmless.

3. **Release.** Unpack `padvinder-release.tar.gz`, write an env file with the variables of "Server layout" (mode 600, outside the release; `SMTP_*` and `MAIL_FROM` of the new host's mail service), then from inside `release/`:

   ```sh
   node --env-file=release.env --env-file=<env file> api/dist/migrate.js migrations
   node --env-file=release.env --env-file=<env file> api/dist/main.js      # as a service
   node --env-file=release.env --env-file=<env file> worker/dist/main.js   # as a second service
   ```

   Or run the container image from `infra/container/Dockerfile` twice, once per program. Run both under a supervisor that restarts them (systemd or similar).

4. **Files:** copy uploads once they exist. **DNS:** point the records above at the new host, and let the proxy get certificates. Keep the domain: the passkeys belong to the host name of `PUBLIC_ORIGIN`, and a new one makes every passkey useless (see "DNS").

## Verification

The first deploy to staging (22 November 2026, commit 1a80783, from the maintainer's machine with `pnpm infra:deploy`) is also the test the project plan asks for. Results are recorded here with their dates. Production was provisioned on 23 November 2026 and is deployed: on 25 November 2026 it answered `/api/health` with the commit of pull request 20. Still open: the PostGIS "core procs need upgrade" message (Alwaysdata support asked, 22 November 2026), and the monitoring command, which is deliberately not set (external monitoring of `/api/health` is preferred). Decision: staging stays on by default; revisit when slice 1 adds authentication and email, and before the season.

| What                                                                                                                                                                                                                                                                                      | How to check                                                                                                                     | Status                                                                                                                                                                                                                                                                                                                                                                              |
| ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| pg-boss runs the worker heartbeat every minute                                                                                                                                                                                                                                            | `/api/health` shows a fresh `worker.lastHeartbeatAt`; watch it for a few minutes                                                 | confirmed 22 November 2026: heartbeat every minute; the schedule is stored with time zone `Europe/Amsterdam` (`pgboss.schedule`)                                                                                                                                                                                                                                                    |
| pg-boss comes back after Alwaysdata restarts the worker                                                                                                                                                                                                                                   | Restart the worker (`pnpm infra:services --restart` or the panel); the heartbeat resumes                                         | confirmed 22 November 2026: the heartbeat resumes after a restart                                                                                                                                                                                                                                                                                                                   |
| The worker really restarts on a deploy (the health check cannot tell an old worker's heartbeat from a new one)                                                                                                                                                                            | Panel, Advanced, Processes: the worker's start time after a deploy; the service log shows the shutdown on `SIGHUP`               | confirmed 22 November 2026: the service log shows "Received SIGTERM, shutting down" and "Worker started" at each deploy                                                                                                                                                                                                                                                             |
| A restart makes API and worker exit cleanly and start again (Alwaysdata sends `SIGTERM`)                                                                                                                                                                                                  | Service log in `admin/logs/services/` after a restart                                                                            | confirmed 22 November 2026, but it is `SIGTERM`, not `SIGHUP`: both log "Received SIGTERM, shutting down", exit 0 within about 1 s and are back within about 2 s. The `SIGHUP` handler stays, harmless                                                                                                                                                                              |
| An SSE connection to `/api/events` stays open for an evening without buffering by the proxy                                                                                                                                                                                               | `curl -N https://staging.padvinder.net/api/events` for an evening; heartbeat events arrive at once, not in bursts                | confirmed 22 November 2026: unbuffered; keepalives exactly every 25 s, worker heartbeats on time; one connection stayed open 33 minutes without a gap over 40 s until a restart closed it cleanly, and the client reconnected within 5 s (about 45 minutes observed in total, not a full evening)                                                                                   |
| `LISTEN`/`NOTIFY` works on port 5432                                                                                                                                                                                                                                                      | Worker heartbeats arrive over SSE (they travel by `NOTIFY`)                                                                      | confirmed 22 November 2026: events travel worker, PostgreSQL, API, SSE                                                                                                                                                                                                                                                                                                              |
| PostGIS version, and whether `postgis_full_version()` still says "core procs need upgrade" on the new databases                                                                                                                                                                           | `select postgis_full_version()`; if it does, ask Alwaysdata support to run the upgrade                                           | PostgreSQL 18.7 and PostGIS 3.6.2 confirmed 22 November 2026. OPEN: on 22 November 2026 `postgis_full_version()` on the staging database still says "core procs need upgrade"; the maintainer asked Alwaysdata support to run the upgrade. Check again after their answer, and on the production database                                                                           |
| The migrations run with the database user's rights                                                                                                                                                                                                                                        | The first deploy's migration step                                                                                                | confirmed 22 November 2026: the first deploy migrated with the database user's rights; `CREATE EXTENSION IF NOT EXISTS postgis` is a no-op (PostGIS already enabled)                                                                                                                                                                                                                |
| Database encoding `UTF8` and locale `C.UTF-8`                                                                                                                                                                                                                                             | `select datcollate, datctype, datlocprovider, pg_encoding_to_char(encoding) from pg_database where datname = current_database()` | the migrate step's check of encoding and locale passed on the first deploy (22 November 2026)                                                                                                                                                                                                                                                                                       |
| The database accepts TLS connections from outside                                                                                                                                                                                                                                         | `psql "sslmode=require host=postgresql-<account>.alwaysdata.net ..."` from your machine                                          | confirmed 22 November 2026: STARTTLS on 5432, valid Let's Encrypt certificate for `*.alwaysdata.net`. Port 5432 is reachable from the internet, so the database password is its only protection                                                                                                                                                                                     |
| Time zones: the server's, the database's, and that of scheduled jobs                                                                                                                                                                                                                      | `date` and `echo "$TZ"` over SSH, `show timezone` in `psql`; pg-boss schedules use Europe/Amsterdam explicitly                   | confirmed 22 November 2026: server (SSH and services) CET through `/etc/localtime`; PostgreSQL session `GMT` (UTC, as the spec wants); pg-boss schedule `Europe/Amsterdam`                                                                                                                                                                                                          |
| Memory use of the four processes (API and worker, production and staging) fits in 1 GB                                                                                                                                                                                                    | Panel, Advanced, Processes, after a day of use                                                                                   | staging measured 22 November 2026 (panel, about 35 minutes after the deploy): API and worker about 79 MB together, flat over 30 minutes; start-up peak about 180 MB; per process at most API 80 MB, worker 65 MB; reverse proxy about 13 MB. Projection for both environments: about 185 MB steady, about 315 MB if all restart at once, of 1 GB. OPEN: production not measured yet |
| The non-interactive shell of the main SSH user `<account>` prints nothing (rsync and the deploy's output depend on it)                                                                                                                                                                    | `ssh <account>@ssh-<account>.alwaysdata.net true` prints nothing; the first deploy's upload works                                | confirmed 22 November 2026: rsync and the remote commands of the first deploy worked                                                                                                                                                                                                                                                                                                |
| `NODEJS_VERSION=24` gives Node.js 24 in the services and over SSH                                                                                                                                                                                                                         | `NODEJS_VERSION=24 node --version` over SSH; the health check passing                                                            | confirmed 22 November 2026: the new commit passed its health check                                                                                                                                                                                                                                                                                                                  |
| The API requires `ssh_user` on a service (confirmed 22 November 2026: 400 without it); both services name the main SSH user `<account>`. UNVERIFIED: the form in which a listed service reports `ssh_user` (an id is assumed; an object with `id` or `href`, or an href, is accepted too) | `--inspect` after the first apply shows `ssh_user` of our services; a second plan shows them `ok`                                | confirmed 22 November 2026: services run as the main SSH user, looked up by name; the first deploy and restart worked                                                                                                                                                                                                                                                               |
| Database fields `locale` (`"C.UTF-8"`) and `extensions` (`["postgis"]`), create-only. The API has no `encoding` field: the migrate step's check of encoding and locale is the gate                                                                                                        | `--inspect`, and the SQL check above                                                                                             | confirmed 22 November 2026 (`--inspect`); encoding by the SQL check not yet verified                                                                                                                                                                                                                                                                                                |
| `database/user.permissions` is keyed by database name and lists every database of the account (`NONE` where the user has no rights)                                                                                                                                                       | `--inspect`                                                                                                                      | confirmed 22 November 2026                                                                                                                                                                                                                                                                                                                                                          |
| A site does not keep the `name` sent on create, so provisioning finds it by its first address                                                                                                                                                                                             | `--inspect`; a second plan shows the site `ok`                                                                                   | confirmed 22 November 2026                                                                                                                                                                                                                                                                                                                                                          |
| The reverse proxy's target field is `url` (confirmed 22 November 2026: the API requires it). UNVERIFIED: that the proxy reaches `http://services-<account>.alwaysdata.net:<port>` over IPv6                                                                                               | `--inspect`; `https://staging.padvinder.net/api/health` answers                                                                  | confirmed 22 November 2026: `/api/health` answers 200 through the proxy over https; `/app/`, `/app/more`, `/` and `/app/manifest.webmanifest` are served; http redirects to https (301)                                                                                                                                                                                             |
| UNVERIFIED: site `addresses` order                                                                                                                                                                                                                                                        | A second plan shows `ok`                                                                                                         | confirmed 22 November 2026: addresses are stored with the root path (`staging.padvinder.net/`) and sites are matched on that                                                                                                                                                                                                                                                        |
| UNVERIFIED: service `environment` format (`NAME=value`, space-separated)                                                                                                                                                                                                                  | `--inspect`                                                                                                                      | confirmed 22 November 2026: the services start with the env they are given (the health check passed)                                                                                                                                                                                                                                                                                |
| UNVERIFIED: the service on/off field `is_disabled`                                                                                                                                                                                                                                        | Staging services off and on; the panel shows the change                                                                          | confirmed 22 November 2026: the restart through the API also started services that Alwaysdata had stopped after "maximum restart attempts reached" before the first release. OPEN: switching staging off and on from the workflow not tried                                                                                                                                         |
| The ssh-agent of the credentials step outlives that step on GitHub's runner, and the job's last step stops it                                                                                                                                                                             | The deploy's upload works; the step "Stop the SSH agent" prints nothing (not "had already stopped")                              | not yet verified on GitHub's runner; the first deploy was run from the maintainer's machine (22 November 2026)                                                                                                                                                                                                                                                                      |
| The status codes of the API's `PATCH` and `restart` (the fake answers 204)                                                                                                                                                                                                                | The first apply and deploy succeed                                                                                               | confirmed 22 November 2026: the first provision and deploy succeeded                                                                                                                                                                                                                                                                                                                |

Login and mail, after the rollout of login ("Rolling out login"):

| What                                                                                                                                                                                    | How to check                                                                                                                                                                                                                                                                                                                                                                                    | Status                                                                                                              |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| The API logs in to `smtp-<account>.alwaysdata.net` on port 465 with TLS as `noreply@padvinder.net`. Taken from Alwaysdata's login details page, which lists only port 465               | Ask for a code on staging; the mail arrives. A failure is in the API's service log (`admin/logs/services/`), without the address                                                                                                                                                                                                                                                                | confirmed 25 November 2026: a code mail from staging arrives                                                        |
| A login code reaches Gmail, Outlook, iCloud, KPN and Ziggo inboxes, not the spam folder                                                                                                 | Ask for a code for an address at each; look in the inbox and the spam folder                                                                                                                                                                                                                                                                                                                    | confirmed for Gmail 25 November 2026. OPEN: Outlook, iCloud, KPN and Ziggo                                          |
| SPF, DKIM and DMARC pass                                                                                                                                                                | In Gmail, "Show original" on a code mail: `SPF: PASS`, `DKIM: PASS`, `DMARC: PASS`. If they do not pass after the DNS records are in place, move to a mail service                                                                                                                                                                                                                              | confirmed 25 November 2026: Gmail's "Show original" on a code mail from staging says `PASS` for SPF, DKIM and DMARC |
| Alwaysdata's reverse proxy passes the client's IP address in a header the client cannot forge, so the login limit per IP address means something, and so does the Sentry tunnel's limit | Ask for codes with a forged `X-Forwarded-For`; the limit must follow the real address (look at the keys in `rate_limits`; sessions do not store the address). If not, all users share one limit per path, and all phones share the tunnel's one bucket of 120 envelopes a minute (`POST /api/sentry-tunnel`, per client address): the apps' errors would then be dropped (429) in a busy minute | OPEN                                                                                                                |

Mail from the worker, after the pull request for adding people (3a of the portal administration):

| What                                                                                                                                         | How to check                                                                                                                                                                                                                              | Status |
| -------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------ |
| A queued mail leaves the worker on staging: pg-boss's queue in the staging database, the worker's SMTP login, `[STAGING]` before the subject | In the staging portal, add a fresh address of your own to a working group; the mail "Je bent toegevoegd aan werkgroep ..." arrives within a minute. A failure is in the worker's service log, with the kind of mail and never the address | OPEN   |
| A list of twenty addresses arrives in full, about 2 seconds apart, and none in the spam folder                                               | Add twenty addresses of your own (plus-addresses at one provider are fine) in one go; compare the arrival times and look in the spam folder. If Alwaysdata throttles or refuses, the worker's log shows the retries                       | OPEN   |
| Whether the greeting above the code line ("Hallo {naam},") keeps a phone from offering the code from the mail                                | Ask for a login code on an iPhone and an Android phone with the mail app open; note whether the keyboard offers the code from the mail                                                                                                    | OPEN   |
| The API's own pg-boss instance (it only sends) makes the queue on a fresh database and stays within its 2 connections                        | After the first add on staging, `select count(*) from pg_stat_activity where datname = current_database()` stays within the plan; the API's log shows no pg-boss errors                                                                   | OPEN   |

Sentry on the server (the project `padvinder-server`), after "Rolling out Sentry":

| What                                                                                                                                                                                     | How to check                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           | Status                                                                                                                                 |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------- |
| A test error on staging arrives in Sentry with the commit, the environment `staging`, the account ID and the trace with its database query; no IP address, cookie or email address in it | Log in to the staging portal as a platform admin, copy the session cookie, then `curl -X POST https://staging.padvinder.net/api/system/test-error -H "Cookie: <cookie>" -H "Origin: https://staging.padvinder.net"` (answers 500). Open the issue in Sentry                                                                                                                                                                                                                                                                                                                                            | confirmed 27 November 2026 on staging, and on production by the maintainer                                                             |
| The services reach Sentry                                                                                                                                                                | On staging and on production: the test error (row above) arrives in `padvinder-server`, and a browser error and a problem report in `padvinder-browser`. The services send all Sentry traffic over IPv4 (`SENTRY_ADDRESS_FAMILY`, see `docs/agents/monitoring.md`). On 27 November 2026 every request of the API and the worker to Sentry got 403 with an HTML page from Google's front end, while the same requests from the SSH host got 200 over IPv4 and IPv6; a connection test from the services (since removed) showed IPv4 arriving and IPv6 refused with 403                                  | confirmed 27 November 2026 over IPv4 on staging (IPv6 refused by Google's front end), and on production by the maintainer's test error |
| The uptime monitor mails within about four minutes of an outage                                                                                                                          | The free plan has one monitor, so first point it at `https://staging.padvinder.net/api/health` for the test. Stop staging's worker in the panel (Advanced, Services), because `pnpm infra:services --environment staging --disable` stops both services of staging: either way `/api/health` answers 503 or nothing, and the outage mail must come within about four minutes. Then start the worker (or `--enable`) and point the monitor back at `https://padvinder.net/api/health`. Second choice: stop production's worker briefly in the panel, outside the season, with the monitor on production | OPEN                                                                                                                                   |
| The memory of API and worker with Sentry, production and staging, fits in 1 GB                                                                                                           | The panel, Advanced, Processes, after an evening of use; compare with the numbers before Sentry                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        | OPEN                                                                                                                                   |
| The Node.js version on Alwaysdata is at least 24.13, so Sentry's module hooks are stable (Sentry logs a warning at start otherwise)                                                      | `node --version` over SSH, and the service log after a restart has no Sentry warning about the Node.js version                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | OPEN                                                                                                                                   |
| The source maps upload works from the Deploy workflow, and a stack trace in Sentry shows the TypeScript source                                                                           | After a deploy: the step "Upload source maps" is green, and the test error's stack trace shows `.ts` files                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | OPEN                                                                                                                                   |

Sentry in the browser and problem reports (the project `padvinder-browser`), after "Rolling out Sentry" and a deploy of the pull request that adds them. Open the issues of this table in `padvinder-browser`:

| What                                                                                                                                                                             | How to check                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                | Status                                                                 |
| -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------- |
| An error thrown in the app on a phone arrives through the tunnel with a readable stack trace (TypeScript source from the browser source maps) and without the phone's IP address | On staging, from a phone on mobile data: remote-debug the phone (Android: `chrome://inspect`; iPhone: Safari's Develop menu), open `https://staging.padvinder.net/app/` and run `setTimeout(() => { throw new Error("Testfout") })` in the console (an error thrown directly in DevTools is not reported, hence the `setTimeout`). Open the issue in `padvinder-browser`: the stack trace is readable (TypeScript source, not minified code); the event holds no IP address of the phone; the tag `service` is `app`; and the user has only an ID, no email address. An error thrown from the console only passes through the SDK's wrapper frame, so the source map lookup through the app's own code is confirmed on the first real error | OPEN                                                                   |
| The same for an error in the portal, from a laptop                                                                                                                               | As above, in the staging portal                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | OPEN                                                                   |
| A problem report from the app arrives as user feedback with the name and address when "Stuur mijn naam en e-mailadres mee" is on, and with only the account ID when it is off    | In the staging app: Meer, Meld een probleem, send one of each. Open both in `padvinder-browser`, User Feedback                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | OPEN                                                                   |
| A problem report from the portal arrives the same way                                                                                                                            | The button "Meld een probleem" in the staging portal, one with and one without contact details                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | OPEN                                                                   |
| A report from a crash screen is linked to the crash's event                                                                                                                      | This cannot be forced on a production build: the dev crash routes are absent there, and an error thrown in the console reaches `window.onerror` but never the crash screen (only a React error boundary or the router's error element shows it). It is covered by the end-to-end tests (`e2e/problem-reports.spec.ts`, `e2e/portal-problem-reports.spec.ts`) and the real-SDK test `apps/mobile/src/components/crash-monitoring.test.tsx`. On staging or production, check it on the first real crash report: the feedback in Sentry shows the linked issue                                                                                                                                                                                 | OPEN                                                                   |
| A problem report on production mails the maintainer                                                                                                                              | Send one from the production app (outside the season, as the maintainer); the alert rule for new user feedback mails within a few minutes                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   | confirmed 27 November 2026 by the maintainer (the alert rules are set) |
| The tunnel forwards without the phone's headers and without a cookie                                                                                                             | In the Network tab or with `curl -X POST https://staging.padvinder.net/api/sentry-tunnel --data-binary @envelope` (an envelope from the browser's Network tab): 2xx, and the event in Sentry has no `user_agent` and no IP address                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          | OPEN                                                                   |

Passkeys and the emergency procedure, after the pull request "Passkeys exist":

| What                                                                                                                                                                                                          | How to check                                                                                                                                                                      | Status                                                             |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------ |
| The database session command in "Operating notes" opens `psql` on the environment's database over SSH (`psql` is on the SSH host, and Node reads the env file), and the password is in no process's arguments | Run it on staging; type `select current_database();`, and in a second SSH session `ps -o args` for that user shows `psql` without the URL or password                             | OPEN (tried locally against a stand-in env file, 26 November 2026) |
| "The last platform admin lost all passkeys" (`docs/emergency-procedures.md`) works on the real account                                                                                                        | On staging, with a test platform admin who has a passkey: follow the steps, then log in with a code and add a new passkey as a first one; Toegangssleutels shows only the new one | OPEN                                                               |
| Passkeys work on the real domains (relying party ID `padvinder.net` and `staging.padvinder.net`)                                                                                                              | On staging: make a passkey in the portal, then let the confirmation lapse (or log in again with a code) and confirm with it in the modal "Bevestig dat jij het bent"              | OPEN                                                               |

Drain imports from the worker, after the pull request "Drains on the server" (plan 3a of the drain register):

| What                                                                                                                                                                                                       | How to check                                                                                                                                                                                                                                                                                                                                                                                                                                            | Status |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------ |
| The worker reaches Overpass from Alwaysdata: the service machines' addresses (IPv6) are not refused, as Sentry's front end once refused them, and a fetch of the cells around a few drains returns streets | On staging, an organization admin starts an import in the portal (`/drains/import`, "Importeer putten" on the page Putten, with a small made-up GeoJSON file in Houten or elsewhere); the page leaves the waiting step for the overview within a few minutes and the mail "Het overzicht van je import staat klaar" arrives. A failure is in the worker's log as "Overpass did not give streets" with the host, the attempt and the status, never a box | OPEN   |
| The drain import job and its second Overpass instance work: when the first instance answers 429 or 504, the worker waits 30 seconds, tries again and then moves on to overpass.private.coffee              | Read the worker's log during the check above; if the main instance is quiet, set `OVERPASS_ENDPOINTS` on staging to a refused address followed by the real one and look for the warnings and then the success                                                                                                                                                                                                                                           | OPEN   |
| The expiry job runs at 03:30 Europe/Amsterdam (queue `drain-import-expiry`) and the API's and the worker's pg-boss instances together stay within the memory of 1 GB                                       | The next morning: `select name, state, created_on from pgboss.job where name = 'drain-import-expiry' order by created_on desc limit 3` in the database session of "Operating notes"                                                                                                                                                                                                                                                                     | OPEN   |
| The worker's peak memory while it fetches and parses one dense-city box (16 cells) stays within the 1 GB plan, next to the API, staging and production                                                     | On staging, import a file whose drains cover a dense city centre (a made-up one with points spread over a 4 × 4 cell block) while watching the worker's memory in the Alwaysdata panel or `ps -o rss` over SSH during the fetch; the peak must leave room for the other services                                                                                                                                                                        | OPEN   |

When a name differs, change it in `src/resources.ts` only, and the fake in `src/testing/fake-api.ts` if its answers differ.

Backups, after the pull request "Back up the databases to Backblaze B2":

| What                                                                              | How to check                                                                                                                                                                                                                                                                           | Status |
| --------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------ |
| `pg_dump` 18 is on the service machines                                           | The worker's start line says `pg_dump found` with a 18.x version, on both environments. If it says `pg_dump is missing`: plan B, a scheduled task on the SSH host running `backup.js --reason nightly` at 03:00, created by provisioning through `/v1/job/` (a follow-up pull request) | OPEN   |
| The first nightly object is in B2, and the monitor's check-ins arrive             | The next morning: an object `<environment>/<time>-nightly.dump.age` in the bucket; in Sentry the monitor `database-backup` shows `in_progress` then `ok` (production only)                                                                                                             | OPEN   |
| The server key cannot delete                                                      | With the key's own credentials, `b2 rm` or the S3 `DeleteObject` on a backup is refused; with the account owner's login too, within 35 days (Object Lock)                                                                                                                              | OPEN   |
| A staging key cannot write under `production/`                                    | With the staging key, an S3 `PutObject` of a small file under `production/` is refused                                                                                                                                                                                                 | OPEN   |
| The dump's size and the worker's peak memory during a run                         | The size in the worker's `info` line of a staging run; the memory in the Alwaysdata panel (Processes) or `ps -o rss` over SSH during it. Both must leave room for the other services; write the size here                                                                              | OPEN   |
| The deploy's backup step works on the SSH host                                    | The log of the first production deploy after the merge shows the backup step with its object key's time, before the migrations                                                                                                                                                         | OPEN   |
| A false alarm after a worker restart between an attempt and its retry is possible | Known, rare (a deploy at 03:00): the retry opens a new check-in and the old one times out. Not checked, only named                                                                                                                                                                     | OPEN   |
| A false alarm after a slow first failure is possible                              | Known: a first attempt that fails slowly (for example the 5-minute upload timeout) plus the 15-minute retry delay can exceed the monitor's 20-minute maximum run time, so Sentry may report a timeout even when the retry succeeds. The 20 minutes is the design value; kept           | OPEN   |
