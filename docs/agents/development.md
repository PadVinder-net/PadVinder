# Development, release and deployment

Read this for workspace setup, local databases and mail, the release build, CI job rules, deployment, generated files and toolchain pins.

The commands: [AGENTS.md](../../AGENTS.md). Tests: [testing.md](testing.md). Sentry and source maps: [monitoring.md](monitoring.md). The server side: `infra/alwaysdata/README.md`.

## Workspaces and ports

- One shared Compose project, `padvinder` (image `imresamu/postgis:18-3.6-bookworm`, host port 54329), serves all workspaces. Each workspace gets `padvinder_<workspace>` and `padvinder_<workspace>_test`, named after `CONDUCTOR_WORKSPACE_NAME`, or outside Conductor (Orca, a plain git worktree) after the worktree's directory name. A name over 39 characters is shortened (32 characters and a checksum) so test database names fit PostgreSQL's 63 bytes.
- Ports start at a base B: API B, mobile B+1, portal B+2, Storybook B+3. B is `CONDUCTOR_PORT`; outside Conductor it is the `API_PORT` already in the worktree's `.env` if no other worktree has it, else the first of 4100, 4110, 4120, … that no other worktree of the repository has in its `.env`.
- `scripts/lib/workspace-env.sh` decides both. The workspace scripts source it; bash and zsh can too (in Orca, before a command: `source scripts/lib/workspace-env.sh`).
- Conductor runs setup and teardown from its repository settings, Orca from `orca.yaml` (`scripts.setup` and `scripts.archive`). Orca reads the archive hook from the primary checkout, so a change to it works only once it is on `main`.
- Setup writes `.env`; put overrides in `.env.local`. `.env.example` lists all variables, including `SENTRY_DSN` (empty: Sentry is off), `SENTRY_BROWSER_DSN` (empty: the tunnel and problem reports drop what they get) and `PADVINDER_ENVIRONMENT` (`development`). `ALLOWED_ORIGINS` is a comma-separated list of exact origins (no path, no trailing slash); production sets one.

## Database

- Locale `C.UTF-8`; sort Dutch text with `COLLATE "nl-NL-x-icu"`. The migrations refuse a database whose encoding is not `UTF8` or whose `lc_collate`/`lc_ctype` is not `C.UTF-8`. Changing `POSTGRES_INITDB_ARGS` needs `docker compose down -v`.
- The local container runs with `fsync=off` for fast test databases. A Docker VM crash can corrupt them (setup recreates them), so this is local only, never production.
- After changing `docker-compose.yml`, run `docker compose up -d --wait db` once. It recreates the shared container, so other workspaces lose their connection for a few seconds.
- Only the core `postgis` extension.
- The image matches Alwaysdata's major and minor versions, not the patch versions (once PostgreSQL 18.1 and PostGIS 3.6.1 locally against 18.7 and 3.6.2). `docker compose pull` updates it.

## Login and mail

- Mailpit (`mail`, image `axllent/mailpit`, pinned) in the shared Compose project catches all mail: SMTP on host port 54325, the inbox and its API on http://localhost:54326 (`MAILPIT_URL`). All workspaces share the inbox.
- To log in locally, enter a made-up address ending in `@example.test` in the app (a new address makes a new account; seeded people: "Seed data" in [testing.md](testing.md#seed-data)) and read the code in the inbox.
- Setup writes the login variables to `.env`: `AUTH_SECRET` (random, at least 32 characters; the API refuses to start without it), `PUBLIC_ORIGIN` (the mobile origin; Better Auth's base URL, must be one of `ALLOWED_ORIGINS`), `SMTP_HOST`, `SMTP_PORT`, `MAIL_FROM`, `LOGIN_RATE_LIMITS=off` and `MAILPIT_URL`. `SMTP_USER` and `SMTP_PASSWORD` are optional (not for Mailpit); with them the API and the worker require TLS.
- The worker reads the same `PUBLIC_ORIGIN`, `SMTP_*`, `MAIL_FROM` and `MAIL_SUBJECT_PREFIX`, and refuses to start without `PUBLIC_ORIGIN`, `SMTP_HOST`, `SMTP_PORT` and `MAIL_FROM`. A queued mail reaches Mailpit through the worker `pnpm dev` runs, a few seconds after the change and at least 2 seconds after the previous mail; with no worker running it waits in the queue.
- Locally `PUBLIC_ORIGIN` is the mobile origin, so the portal link in the first-coordinator and organization-admin mails opens the app's dev server, not the portal port. Staging and production serve both from one origin.
- `pnpm dev:https` serves the apps over HTTPS on the local network and sets what a phone login needs, so `.env.local` stays untouched: `DEV_HTTPS`, `DEV_HTTPS_HOSTS` (`localhost`, the Mac's `<name>.local` and its LAN addresses, the names of the mkcert certificate), `ALLOWED_ORIGINS` (both dev ports on each of those), `PUBLIC_ORIGIN` (the mobile port on the `.local` name, not an IP address, so passkeys work) and `LOGIN_RATE_LIMITS=on` (https requires it). It prints the URL to open on the phone. Logic: `scripts/lib/dev-https-env.ts`.
- One-time phone setup: copy `~/.vite-plugin-mkcert/rootCA.pem` to the phone (the launcher prints the path; the file appears after the first `pnpm dev:https` run). Not the `mkcert -CAROOT` one: the Vite plugin keeps its own CA and signs the dev certificate with it.
- Passkeys also need the `.local` URL on the Mac itself: on `https://localhost` they fail, because the passkey domain is the `.local` name.
- iOS: open the file, install the profile, then Settings > General > About > Certificate Trust Settings and turn on full trust. Android: Settings > Security > Install a certificate > CA certificate. Phone and Mac must be on the same network.
- Android may not resolve `.local`. Then open the URL with the Mac's IP address: a login with a code works, passkeys do not.

## Release

- `pnpm release:build` writes `release/`, packed as `padvinder-release.tar.gz` (top-level `release/`): `api/` and `worker/` (each with `dist/` and production `node_modules`), `mobile/` and `portal/` (the static builds), `migrations/` (the Drizzle folder), `release.env` (`GIT_COMMIT`, plus `MOBILE_DIST_DIR` and `PORTAL_DIST_DIR`, relative to the working directory) and `release.json` (commit, app version, build).
- `release/sourcemaps/` holds the source maps of the server and browser bundles (`release/sourcemaps/mobile`, `release/sourcemaps/portal`) with their Sentry debug IDs, which the build injects with `sentry-cli` in a pinned Docker image (`scripts/sentry-cli.sh`); the served mobile and portal bundles carry the IDs too. The servers never use the maps. The Deploy workflow uploads them (`api` and `worker` to `padvinder-server`, `mobile` and `portal` to `padvinder-browser`) before it switches releases; a failed upload is a warning, never a failed deploy.
- Start it from inside `release/`: `node --env-file=release.env --env-file=<secrets> api/dist/migrate.js migrations` (the folder is its only argument), then `api/dist/main.js` and `worker/dist/main.js`. Variables already in the environment win over both files.
- `infra/container/Dockerfile` builds the image from the same directory (base `node:24-bookworm-slim`, Debian 12 like Alwaysdata). It adds the PostgreSQL 18 client (`pg_dump`, `pg_restore`) from the PGDG repository, for backups; the smoke test checks the version and that `worker/dist/backup.js` loads. `scripts/smoke-test-image.sh` runs it against a database and checks health, the worker heartbeat and both front ends. The Vite builds need no dev ports.

## CI

GitHub Actions, `.github/workflows/ci.yml`, on every pull request and on `workflow_dispatch`. The job names are the required status checks (repository settings, applied by hand by the maintainer: `docs/repository-settings.md`).

- `check`: `pnpm check` against a PostGIS service container (includes the generated-files check).
- `visual`: the Storybook visual tests in the Playwright image; failures upload `visual-diffs`.
- `e2e`: Playwright against `pnpm dev`, in the Playwright image, with PostGIS and Mailpit service containers and made-up login variables (not secrets).
- `scan`: gitleaks over the whole history, and actionlint (`pnpm scan:secrets`, `pnpm lint:workflows`).
- `release / build` (reusable `build-release.yml`): builds the release and the container image from the tarball, smoke-tests it, and uploads the tarball as artifact `release-<full commit sha>`. The deploy workflow calls it too and deploys that tarball.
- `deploy-test`: runs `pnpm test:fake-host` with that tarball (the deploy scripts over SSH against a fake host container), and the credentials action with a throwaway key.

**Which jobs run.** `check` and `scan` always. `visual`, `e2e`, `release / build` and `deploy-test` only when the pull request changes something they test: a job `changes` feeds the changed paths to `scripts/ci-changes.ts`, with rules in `scripts/lib/ci-jobs.ts`. Documentation and unit tests alone skip all four. `visual` runs only for `packages/ui`, the workspace packages it depends on, and its script. `deploy-test` runs only for the deploy path (`infra/`, the deploy workflows and action, the release build, the migrate and main entry points), and then `release` runs too. Dependencies, the tool chain and the CI files run everything; a path no rule knows runs `e2e` and `release`. A skipped job reports as passed, so it still satisfies the required check. If `changes` fails, or on `workflow_dispatch`, everything runs. When you add a file a job depends on outside its covered paths, add it to the rules and their test.

**Secrets and permissions.** The CI workflow uses no secrets; only the deploy workflows (`deploy.yml`, `provision.yml`, `staging-services.yml`) do, through the GitHub environments `staging` and `production`, and `backup-restore-test.yml`, through the environment `backup-test` (the B2 read key and the `age` private key; [backups.md](backups.md)). Deploy's step "Upload source maps" uses `SENTRY_AUTH_TOKEN` and `SENTRY_ORG` (a secret so the public logs never show the organization's slug); Provision writes `SENTRY_DSN` and `SENTRY_BROWSER_DSN` to the env file. All workflows run read-only, except `rotation-reminder.yml`, which opens a yearly issue to rotate the secrets and alone has write permission (`issues: write`, nothing else).

**Pinning.** Every action is pinned to a full commit SHA, and Docker images used by workflows and scripts by tag in the files themselves. Tools run as pinned Docker images from scripts in `scripts/`, so the same command works locally. Dependabot (`.github/dependabot.yml`) opens weekly update pull requests for npm, GitHub Actions and Docker files, but not for the `container:` and `services:` images inside workflows: update those by hand (the Playwright tag together with the package; see "Visual tests" in [testing.md](testing.md#visual-tests)).

## Workflow and deployment

- Every change goes through a pull request and CI, also with one developer. Short-lived branches from `main`. Branch protection on `main` requires the CI checks (`docs/repository-settings.md`).
- Do not install dependencies on the server: the artifact contains everything.
- Merging to `main` builds one release and deploys it to staging; production follows after the maintainer approves it in the run. The production job deploys that run's commit only while it is still the current release of `main` (newer commits that change only ignored paths do not count). If a newer commit changes the release, the job deploys nothing and fails, and that commit's own run deploys it (`scripts/deploy-current.ts`, which reads `paths-ignore` from `deploy.yml`).
- A merge that changes only documentation, unit tests, stories, screenshots or end-to-end tests deploys nothing (`paths-ignore` in `deploy.yml`).
- Only `main` deploys or provisions. Both environments are on one Alwaysdata account, where every SSH user and API token reaches everything, so the GitHub environments `staging` and `production` allow the branch `main` only. A branch reaches staging only by merging, or by the maintainer running the CLI locally.
- Migrations run on the server before the services restart; a failed health check switches back to the previous release.
- Provisioning (`pnpm infra:provision`, or the Provision workflow run by hand from `main`) makes the Alwaysdata sites, services and databases and writes the env file. It creates no SSH user: provisioning and deploys log in as the account's main SSH user, named like the account.
- Staging shares 1 GB of RAM with production and may be switched off (the Staging services workflow).

`infra/alwaysdata/README.md` has the rest: what runs where, the one-time GitHub and Alwaysdata setup, the first-run order, operating notes (rollback, rotating secrets, logs), DNS, rebuilding on another host, and what is not yet verified. Update it in the same pull request when you change a deploy script, a workflow or an environment name.

## Generated files

Never edit them; regenerate and commit both: `packages/db/drizzle/**` with `pnpm db:generate`, and `packages/api-client/openapi.json` and `src/generated/**` with `pnpm api:generate`.

## Toolchain notes

- `@hey-api/openapi-ts` 0.99.0 crashes on TypeScript 7, so `packages/api-client` has a devDependency `typescript@6.0.3` for generation only; its type check uses the root TypeScript 7. When hey-api supports TS 7, drop it and the Dependabot ignore of TypeScript majors in `.github/dependabot.yml`.
- Dependabot also ignores `@types/node` majors: the types follow the Node.js major in `.node-version`.
- pnpm 12 has a minimum release age: very new pinned packages need an exact-version entry in `minimumReleaseAgeExclude` in `pnpm-workspace.yaml`. `allowBuilds: { esbuild: false }` is deliberate.
- `@playwright/test` and `playwright` are pinned exactly and must match the Playwright image tag (a Vitest test checks this).
- The root `tsconfig.json` type-checks `scripts/`, `e2e/` and the root configs. It allows `.ts` import extensions because scripts run with plain `node`.
