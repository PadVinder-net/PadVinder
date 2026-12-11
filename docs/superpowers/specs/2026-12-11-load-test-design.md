# Load test: 100 volunteers at once (issue #93)

Date: 11 December 2026. Status: draft, open questions answered by the maintainer on 11 December 2026.

## Intent

PadVinder runs on Alwaysdata Plus Small: 1 CPU and 1 GB RAM for four Node processes (API and worker, for production and for staging). The database runs on Alwaysdata's separate database servers. The 2027 drain season is a baseline measurement that cannot be redone. If the service is overloaded on a busy evening, drain checks may be lost or volunteers may give up.

The maintainer wants two things:

1. **Proof** that the service holds when about 100 volunteers use the app at the same time.
2. **Insight** into how much CPU and RAM each extra user costs, so the capacity of the plan can be judged without testing again.

The maintainer also wants these numbers **in Sentry as metrics**, so an alert can be set on a threshold during the season. That part outlives the test.

## Goals

- A repeatable load test against staging that simulates up to 100 volunteers, each with the app open and walking a drain route.
- API and worker send process metrics to Sentry: memory, CPU, event-loop delay, open SSE connections and the database pool. This happens in every environment, all the time.
- A result per test run: RSS per open app, CPU per drain check, response times (p50/p95/max) per endpoint, errors, and whether every write was stored exactly once.
- A verdict on 100 users with a projection: how many users fit in 1 GB and 1 CPU next to the other processes.

## Non-goals

- The login mail queue and the login flow. The maintainer is not worried about them (11 December 2026). The test users get their sessions without logging in.
- The portal, drain imports and the street network. Only the volunteer's app is simulated.
- Load-testing production.
- A local or CI load test. The maintainer chose staging only (11 December 2026). A Docker run with `--cpus=1 --memory=1g` was considered and not chosen.
- Setting up the Sentry alerts themselves. The maintainer does that in Sentry once the metrics arrive.
- Offline mode or longer network outages.

## Anti-goals

- Made-up test data left behind on staging, or ever written to production.
- Real personal data or real drain locations in the repository.
- Metrics that leak personal data (names, addresses, IPs, coordinates) into Sentry.
- A test that "passes" while writes were lost or doubled.

## Constraints

- All of `AGENTS.md` applies. In particular: data integrity, idempotent field writes with UUIDv7 IDs made by the client, logging without personal data, every change has tests, and no hand-edited generated files.
- Alwaysdata services run on servers separate from the SSH host (`infra/alwaysdata/README.md`, "Operating notes"). The processes therefore have to report their own numbers, and nothing can sample them over SSH.
- Staging and production share the 1 CPU and 1 GB. A test run takes production's headroom while it lasts. Run it in a quiet window and announce it. December is outside the season.
- The free Sentry Developer plan includes 5 GB of application metrics a month. Gauges every 30 seconds from four processes come to a few MB.
- `AGENTS.md`, the Sentry row of "Backend and hosting", says "no Sentry Logs, Replay or AI features". Metrics are added to that row in the same pull request.

## Approaches

**Where it runs.** Considered:

- **A.** Staging on Alwaysdata.
- **B.** Locally, on the release image in Docker limited to `--cpus=1 --memory=1g`.
- **C.** Both.

The maintainer chose A (11 December 2026). A gives the real CPU, proxy and database. B would have been repeatable without touching production's headroom, but it is not the real host.

**How the load is made.** Considered:

- **A.** Our own TypeScript script that uses the generated API client.
- **B.** k6 in Docker.
- **C.** Artillery.

The maintainer chose A (11 December 2026). Stock k6 cannot do SSE, and an open SSE connection per app is the main per-user cost. k6 and Artillery would also need a second, hand-written copy of the API's URLs and bodies.

**How the processes are measured.** Considered:

- **A.** A periodic stats line in the service log.
- **B.** A stats endpoint on the API.
- **C.** Reading the panel by hand.
- **D.** Sentry metrics.

The maintainer chose D (11 December 2026). It covers API and worker, gives CPU, and allows alerts during the season. C gives no CPU figure. B misses the worker, because the worker has no HTTP.

## Design

### 1. Process metrics in Sentry (permanent)

A module in `packages/monitoring` starts a sampler in the API and the worker after `Sentry.init`. Every 30 seconds it sends gauges through `Sentry.metrics.gauge` (available in the pinned `@sentry/node` 11.21.0):

| Metric                               | Unit        | Source                                                         | Processes   |
| ------------------------------------ | ----------- | -------------------------------------------------------------- | ----------- |
| `process.memory.rss`                 | byte        | `process.memoryUsage().rss`                                    | API, worker |
| `process.memory.heap_used`           | byte        | `process.memoryUsage().heapUsed`                               | API, worker |
| `process.cpu.utilization`            | ratio (0–1) | `process.cpuUsage()` delta (user + system) ÷ wall time elapsed | API, worker |
| `process.event_loop.delay_p99`       | millisecond | `perf_hooks.monitorEventLoopDelay`, reset after each sample    | API, worker |
| `sse.connections`                    | none        | the notification hub's `listenerCount(liveEventsChannel)`      | API         |
| `db.pool.total` / `idle` / `waiting` | none        | `pg.Pool` `totalCount`, `idleCount`, `waitingCount`            | API, worker |

- Each gauge carries the `service` tag (`api` or `worker`). The environment and the release come from Sentry's existing `environment` (`PADVINDER_ENVIRONMENT`) and `release` (`GIT_COMMIT`).
- No other tags. In particular nothing about users or requests.
- No sampler without `SENTRY_DSN`, just as for the rest of Sentry.
- The sampler stops on shutdown, so it does not keep a process alive.
- The one-off backup process (`apps/worker/src/backup.ts`) starts no sampler.
- Builder's call: the exact metric names and units, as long as they are documented. Also whether Sentry's metrics need an extra option in `Sentry.init`.

The rule goes in [monitoring.md](../../agents/monitoring.md). The Sentry row of `AGENTS.md` gains "metrics: process gauges only".

### 2. Test data on staging: setup and teardown

Two new commands in the administration tool (`apps/api/src/cli/run-admin-command.ts`), run over SSH from the live staging release, as the tool already runs:

- **`load-test-setup --users <n>`.** Refuses unless `PADVINDER_ENVIRONMENT` is `staging` or `development`. It creates, in one transaction:
  - one organization, named `LoadTest` (a fixed marker name);
  - one working group;
  - 10 drain routes (`transect` of kind `drain`), each with 12 made-up drains in walking order, in a made-up area;
  - `n` users (`loadtest-<i>@example.test`), each a member of the group, with a safety clearance for the current season;
  - one session per user, with the token signed with `AUTH_SECRET` as Better Auth signs it.

  It prints JSON on stdout: the organization ID, the transect IDs with their drain IDs in order, and per user the cookie value. The session cookies are secrets for made-up accounts on staging. The load script keeps them in memory or in a scratch file outside the repository, never in a log.

- **`load-test-teardown`.** Refuses outside `staging`/`development`. It removes everything under the `LoadTest` organization: rounds, drain checks, drains, transects, memberships, sessions, safety clearances, users and the organization itself. It is safe to repeat, and prints `changed` or `unchanged`.

If setup finds a `LoadTest` organization, it refuses and says to run teardown first.

**No audit entries.** The audit log is append-only: a trigger refuses every update and delete. It also references `organizations` and `users` by foreign key. Test data created through the audited functions (`createOrganization`, `createWorkingGroup`, `createTransect`, the drain import) could therefore never be removed. So setup inserts its rows directly: organization, working group, memberships, drains, transects with their drains, users, safety clearances and sessions. It writes no audit entry.

This is Claude's call, made on 11 December 2026. The data is made-up test data the system writes on staging only, and no one decides anything about a real person. The field writes of the run (rounds, drain checks) write no audit entries either. A test proves that no audit entry refers to the `LoadTest` organization or its users after setup and a run.

### 3. The load script

`pnpm infra:load-test --environment staging`, in a new workspace package `infra/load-test`. It reuses the SSH and environment helpers of `infra/alwaysdata` (`remote.ts`, `environments.ts`, `config.ts`). It is a package of its own because it imports the generated API client, which plain `node` cannot load the way `infra/alwaysdata` runs; it runs with `tsx`. It refuses `production`. Steps:

1. Runs `load-test-setup` over SSH and reads its JSON.
2. Runs the phases below against `PUBLIC_ORIGIN` of the environment, with the generated client (`packages/api-client`) and an SSE client per virtual user. Every request sends `Origin: <PUBLIC_ORIGIN>`, as the app does. Write IDs are UUIDv7, made once per action, as in the app.
3. Writes a result file (JSON plus a Markdown summary) to a directory given by `--out` (default: a temp directory). It holds the start and end time of every phase in UTC, so the Sentry charts can be read per phase.
4. Checks the stored data through `GET /api/rounds/{id}` per round: every check sent is stored exactly once.
5. Runs `load-test-teardown` over SSH, also when a phase fails or the script is interrupted (Ctrl-C).

**A virtual user.** It follows what the app does, as traced in the code on 11 December 2026:

- **Opening the app:**
  - `GET /api/version`, `GET /api/me`, `GET /api/me/running-round`;
  - opens `GET /api/events` and keeps it open;
  - then `GET /api/map`.
- **Starting a round:** `POST /api/rounds` on one of the 10 routes (users are spread over them), then `GET /api/rounds/{id}`, `GET /api/map` and `GET /api/species`.
- **A drain check:** `GET /api/organizations/{id}/animal-suggestions`, then `POST /api/drain-checks` for the next drain of the route. The outcome is `empty` for most checks and `animals` for some, with made-up species counts.
- **About 5% of writes are sent a second time** with the same ID, as the field queue does after a dropped connection. The test then checks that this does not double-count.
- **Stopping:** `POST /api/rounds/{id}/stop`.

`/api/health` is not polled: the app only does that on the System screen.

**Phases.** The numbers are the maintainer's, from 11 December 2026: one volunteer has the app open for 2 hours, checks 12 drains, about 10 minutes apart. All 100 are out at once.

| Phase                 | What happens                                                                                     | What it gives                                                         |
| --------------------- | ------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------- |
| 0. Baseline           | Nothing, 3 minutes                                                                               | Idle RSS and CPU of staging API and worker                            |
| 1. Ramp               | 10, 25, 50, 100 users open the app and stay idle with SSE open. 3 minutes per step               | RSS per open app (slope); keepalive and the 5-minute session re-check |
| 2. Evening start      | All 100 start a round, spread evenly over 2 minutes                                              | Response times and CPU peak of the burst                              |
| 3. Rounds, compressed | Each user does 12 checks, 10 s apart (instead of 10 min), with random jitter of ±3 s, then stops | CPU per drain check; response times under steady writes               |
| 4. Cool-down          | Users close their SSE connections; 3 minutes idle                                                | Whether memory comes back down (no leak per connection)               |

The whole run takes about 25 minutes. `--users` (default 100), the step sizes and the check interval are options, so a smaller dry run is possible.

**Per-user figures.** The summary computes these from the Sentry gauges for the run's time window, which the maintainer reads in Sentry:

- RAM per open app = (RSS at 100 − baseline RSS) ÷ 100 (phase 1).
- CPU per drain check = extra CPU-seconds in phase 3 ÷ the number of checks.
- At the real pace (one check per 10 minutes) the CPU per user is that figure ÷ 600 s.

Builder's call: whether the script also reads the gauges back through Sentry's API, or prints the time windows and the maintainer reads the charts by hand. Reading them back needs a Sentry auth token on the laptop.

### 4. Pass criteria for 100 users

Proposed by Claude, accepted by the maintainer as a first pass (11 December 2026). The script takes them as options, so they can be tightened later:

- **No losses:** no 5xx and no timeouts, and every drain check sent is stored exactly once.
- **Response times:**
  - p95 under 1 s for writes (`POST /api/rounds`, `/api/drain-checks`, `/stop`);
  - p95 under 2 s for `GET /api/map`;
  - no request over 5 s.
- **Memory:** staging API RSS at 100 users, plus production's and staging's other processes at rest (from the same gauges), stays under 800 MB. That leaves 20% headroom of the 1 GB.
- **CPU:** process CPU utilization of the staging API stays under 0.7 during phase 2, and event-loop delay p99 under 200 ms.
- **Memory returns:** in phase 4, RSS returns to within 20% of the level before phase 1.

**When a criterion fails**, this work stops at the report. Each bottleneck it finds becomes its own new issue, linked from #93 (the maintainer, 11 December 2026). This work includes no investigation or fix.

### 5. Recording the result

- **The README.** A new row in `infra/alwaysdata/README.md`, "Verification": "100 volunteers at once", with the date, the commit, and the key numbers: RAM per app, CPU per check, p95s and the verdict. A "Load test" section under "Operating notes" explains how to run it, when (a quiet window, not in the season) and how to read the result.
- **The issue.** The summary goes as a comment on issue #93.
- **The memory open point.** The open point in `AGENTS.md` "Open technical points" about four processes in 1 GB is updated with the outcome.

### 6. Delivery order

This order was agreed with the maintainer on 11 December 2026:

1. **Pull request 1: the Sentry metrics** (section 1). It is deployed to staging and, after the maintainer approves, to production. The memory criterion needs production's numbers too.
2. **Pull request 2: the test itself.** It holds the setup and teardown commands (section 2) and the load script (section 3), plus the "Load test" section in the README.
3. **The run.** The maintainer runs it from their laptop in a quiet window, because it needs their SSH access to staging.
4. **Pull request 3 (small): the result** (section 5). It holds the README row and the update to `AGENTS.md`. The summary also goes as a comment on #93, plus new issues for anything that failed.

The administration tool reads only `DATABASE_URL` today. The new commands also need `AUTH_SECRET` and `PADVINDER_ENVIRONMENT`, which they read from the same env files the services use.

### 7. Tests

- **Sampler:**
  - unit tests with a fake clock and a fake `Sentry.metrics`: the gauges, the CPU calculation, and no sampler without a DSN;
  - a test that it stops on shutdown.
- **Admin commands:**
  - tests against the real test database: setup creates what a virtual user needs, and a user with the printed cookie can `POST /api/rounds` and `/api/drain-checks` on a test app;
  - teardown removes everything and is safe to repeat;
  - both refuse with `PADVINDER_ENVIRONMENT=production`;
  - setup refuses a second time.
- **Load script:**
  - unit tests for the phase scheduler, the statistics (percentiles), the duplicate check and the refusal of `production`;
  - one short end-to-end run of the virtual user (2 users, 2 checks) against a local `pnpm dev`. This can be a fake-host style test outside `pnpm test`, as the builder sees fit.

## Left to the builder

- **Data layout:** the made-up area and the drain coordinates (made up, not real drain locations, per `AGENTS.md`).
- **Statistics:** how the script collects latencies (an in-memory histogram is enough for 100 users).
- **Sentry readback:** see the end of section 3.
- **SSE client:** the `EventSource` implementation for Node. Prefer what `packages/api-client/src/server-events.ts` can already take through `EventSourceImpl`; add a dependency only if Node 24 has no usable one.
- **Composition:** the direct inserts of setup (see "No audit entries"). The route line of a transect may simply join its drains in order.
